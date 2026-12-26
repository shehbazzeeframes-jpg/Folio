// The emailed links: confirm a new account, or open a password reset.
import { type AuthError, isAuthRetryableFetchError } from '@supabase/supabase-js';
import { createClient, createDetachedClient } from '../db/client';
import { rememberRecovery } from './session';

const EXPIRED = '/sign-in?link=expired';
const UNAVAILABLE = '/sign-in?link=unavailable';
const CONFIRMED = '/sign-in?link=confirmed';

/** Codes only: never the token or the email address. */
const log = (what: string, error: AuthError) =>
  console.error(`auth: ${what} failed: ${error.code ?? error.name} (status ${error.status ?? 'none'})`);

/** A server failure says nothing about the link, which may still work later. */
function refused(what: string, error: AuthError): string {
  log(what, error);
  return isAuthRetryableFetchError(error) || (error.status ?? 0) >= 500 ? UNAVAILABLE : EXPIRED;
}

function noSettings(): string {
  console.error('auth: confirm failed: no database settings');
  return UNAVAILABLE;
}

/**
 * Confirms the address and signs nobody in: anyone can sign up with someone else's address, so
 * the account's password may not be the reader's. Sets no cookie and leaves any session alone.
 */
async function confirmEmail(tokenHash: string): Promise<string> {
  const supabase = createDetachedClient();
  if (!supabase) return noSettings();
  const { error } = await supabase.auth.verifyOtp({ type: 'email', token_hash: tokenHash });
  if (error) return refused('confirm email', error);
  // Verifying opens a session on the server. End it, so that it is not left behind.
  const ended = (await supabase.auth.signOut({ scope: 'local' })).error;
  if (ended) log('end of confirmation session', ended);
  return CONFIRMED;
}

/** A reset link does sign in: whoever reads the address chooses the password. */
async function openRecovery(tokenHash: string): Promise<string> {
  const supabase = await createClient();
  if (!supabase) return noSettings();
  const { data, error } = await supabase.auth.verifyOtp({ type: 'recovery', token_hash: tokenHash });
  if (error) return refused('open reset link', error);
  if (!data.session) return EXPIRED;
  const claims = await supabase.auth.getClaims(data.session.access_token);
  if (claims.error) return refused('open reset link', claims.error);
  if (!claims.data) return EXPIRED;
  await rememberRecovery(claims.data.claims.session_id);
  return '/reset-password';
}

/** Verifies a link's token and says where to go next. */
export async function confirmLink(tokenHash: string | null, type: string | null): Promise<string> {
  if (tokenHash && type === 'email') return confirmEmail(tokenHash);
  if (tokenHash && type === 'recovery') return openRecovery(tokenHash);
  return EXPIRED;
}
