'use server';

// Sign up, sign in, password reset and sign out, for React's useActionState.
// Anyone can call these with anything, so each one checks what it was given.
// The words are the ones in docs/design/US-04.md section 7.
import { type AuthError, isAuthRetryableFetchError, isAuthSessionMissingError } from '@supabase/supabase-js';
import { redirect } from 'next/navigation';
import { createClient, createDetachedClient } from '../db/client';
import { appUrl } from '../db/settings';
import { canSetPassword, forgetRecovery, readSession } from './session';

export type AuthState = {
  status: 'idle' | 'sent' | 'error';
  message?: string; // ready to show
  email?: string; // what was typed, so it stays in the field
  field?: 'email' | 'password'; // set when one field is at fault
};

type Fault = Pick<AuthState, 'message' | 'field'>;

const BAD_EMAIL: Fault = { field: 'email', message: 'Enter an email address, like name@example.com.' };
const SHORT_PASSWORD: Fault = { field: 'password', message: 'Use at least 8 characters.' };
const LONG_PASSWORD: Fault = { field: 'password', message: 'That password is too long. Use a shorter one.' };
const WEAK_PASSWORD: Fault = { field: 'password', message: 'Choose a stronger password.' };
const NO_MATCH: Fault = { message: "That email and password don't match a confirmed account." };
const DATABASE_DOWN: Fault = { message: "The database isn't running. Start it with npm run db:start." };
const TOO_MANY: Fault = { message: 'Too many tries. Wait a few minutes and try again.' };

const read = (form: FormData, name: string): string => {
  const value = form.get(name);
  return typeof value === 'string' ? value : '';
};

const emailFault = (email: string): Fault | null =>
  email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? null : BAD_EMAIL;

function newPasswordFault(password: string): Fault | null {
  if (password.length < 8) return SHORT_PASSWORD;
  // The limit of the password hash, counted in bytes.
  if (new TextEncoder().encode(password).length > 72) return LONG_PASSWORD;
  return null;
}

/** Codes only: never the email address or the password. */
const log = (what: string, error: AuthError) =>
  console.error(`auth: ${what} refused: ${error.code ?? error.name} (status ${error.status ?? 'none'})`);

/**
 * The refusals of sign up and reset that may be shown, because they say nothing about whether an
 * account exists. Every other one is answered as if the email had been sent.
 */
function shownFault(error: AuthError): Fault | null {
  if (isAuthRetryableFetchError(error)) return DATABASE_DOWN;
  if (error.code === 'over_request_rate_limit') return TOO_MANY;
  if (error.code === 'weak_password') return WEAK_PASSWORD;
  if (error.code === 'email_address_invalid') return BAD_EMAIL;
  if (error.code === 'validation_failed' && /email address/i.test(error.message)) return BAD_EMAIL;
  if (error.code === 'signup_disabled' || error.code === 'email_provider_disabled') {
    return { message: "New accounts can't be created at the moment." };
  }
  return null;
}

const confirmUrl = () => `${appUrl()}/auth/confirm`;

export async function signUp(_prev: AuthState, form: FormData): Promise<AuthState> {
  const email = read(form, 'email').trim();
  const password = read(form, 'password');
  const fault = emailFault(email) ?? newPasswordFault(password);
  if (fault) return { status: 'error', email, ...fault };

  // Sets no cookie, so nothing in the answer depends on whether the account exists.
  const supabase = createDetachedClient();
  if (!supabase) return { status: 'error', email, ...DATABASE_DOWN };
  const { error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: confirmUrl() } });
  if (error) {
    log('sign up', error);
    const shown = shownFault(error);
    if (shown) return { status: 'error', email, ...shown };
  }
  return {
    status: 'sent',
    email,
    message: `If ${email} can be used to sign up, a link is on its way. Open it to finish. If you already have an account, sign in instead.`,
  };
}

export async function signIn(_prev: AuthState, form: FormData): Promise<AuthState> {
  const email = read(form, 'email').trim();
  const password = read(form, 'password');
  const fault = emailFault(email);
  if (fault) return { status: 'error', email, ...fault };
  // No length rule here: an empty or short password is simply one that does not match.
  if (!password) return { status: 'error', email, ...NO_MATCH };

  const supabase = await createClient();
  if (!supabase) return { status: 'error', email, ...DATABASE_DOWN };
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    if (isAuthRetryableFetchError(error)) return { status: 'error', email, ...DATABASE_DOWN };
    if (error.code === 'over_request_rate_limit') return { status: 'error', email, ...TOO_MANY };
    if (['invalid_credentials', 'email_not_confirmed', 'user_banned'].includes(error.code ?? '')) {
      return { status: 'error', email, ...NO_MATCH };
    }
    log('sign in', error);
    return { status: 'error', email, message: "Signing in didn't work. Try again." };
  }
  await forgetRecovery();
  redirect('/');
}

export async function requestPasswordReset(_prev: AuthState, form: FormData): Promise<AuthState> {
  const email = read(form, 'email').trim();
  const fault = emailFault(email);
  if (fault) return { status: 'error', email, ...fault };

  // As in signUp: no cookie.
  const supabase = createDetachedClient();
  if (!supabase) return { status: 'error', email, ...DATABASE_DOWN };
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: confirmUrl() });
  if (error) {
    log('password reset', error);
    const shown = shownFault(error);
    if (shown) return { status: 'error', email, ...shown };
  }
  return {
    status: 'sent',
    email,
    message: `If ${email} has an account, a link is on its way. Open it to choose a new password.`,
  };
}

export async function setNewPassword(_prev: AuthState, form: FormData): Promise<AuthState> {
  if ((await readSession()).status === 'unavailable') return { status: 'error', ...DATABASE_DOWN };
  const supabase = await createClient();
  if (!supabase || !(await canSetPassword())) redirect('/forgot-password');

  const password = read(form, 'password');
  const fault = newPasswordFault(password);
  if (fault) return { status: 'error', ...fault };

  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    if (isAuthRetryableFetchError(error)) return { status: 'error', ...DATABASE_DOWN };
    if (isAuthSessionMissingError(error)) redirect('/forgot-password');
    if (error.code === 'same_password') {
      return { status: 'error', field: 'password', message: 'That is your current password. Choose a different one.' };
    }
    if (error.code === 'weak_password') return { status: 'error', ...WEAK_PASSWORD };
    log('new password', error);
    return { status: 'error', message: "Your password wasn't changed. Try again." };
  }
  await forgetRecovery();
  redirect('/');
}

/** Signs out this browser only. */
export async function signOut(): Promise<void> {
  const supabase = await createClient();
  // The session's cookies are cleared even when the database cannot be told.
  const error = (await supabase?.auth.signOut({ scope: 'local' }))?.error;
  if (error) log('sign out', error);
  await forgetRecovery();
  redirect('/sign-in');
}
