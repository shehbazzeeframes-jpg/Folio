// Who is signed in. Every page, action and route asks here, whatever src/proxy.ts did.
import { isAuthRetryableFetchError } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { createClient } from '../db/client';
import { cookieSecurity } from '../db/settings';

type User = { id: string; email: string };
type Session = { status: 'signed_in'; user: User } | { status: 'signed_out' } | { status: 'unavailable' };

/** Names the session that a reset link opened, which alone may set a new password. */
const RECOVERY_COOKIE = 'folio-recovery';
const RECOVERY_SECONDS = 60 * 60;

/** Like getUser, but tells a visitor apart from a database that cannot be reached. */
export const readSession = cache(async (): Promise<Session> => {
  const supabase = await createClient();
  if (!supabase) return { status: 'unavailable' };
  // getUser asks the auth server, so a session that was signed out elsewhere is refused.
  const { data, error } = await supabase.auth.getUser();
  if (error) return { status: isAuthRetryableFetchError(error) ? 'unavailable' : 'signed_out' };
  return { status: 'signed_in', user: { id: data.user.id, email: data.user.email ?? '' } };
});

/** Null for a visitor, and also when the database is down, so that the sign-in page still shows. */
export async function getUser(): Promise<User | null> {
  const session = await readSession();
  return session.status === 'signed_in' ? session.user : null;
}

export async function requireUser(): Promise<User> {
  return (await getUser()) ?? redirect('/sign-in');
}

export async function canSetPassword(): Promise<boolean> {
  const marked = (await cookies()).get(RECOVERY_COOKIE)?.value;
  if (!marked || !(await getUser())) return false;
  const supabase = await createClient();
  const claims = (await supabase?.auth.getClaims())?.data?.claims;
  if (!claims || claims.session_id !== marked) return false;
  // The token also has to say that an emailed link opened it, recently. The cookie alone is not proof.
  const earliest = Date.now() / 1000 - RECOVERY_SECONDS;
  return (claims.amr ?? []).some((a) => typeof a !== 'string' && a.method === 'otp' && a.timestamp > earliest);
}

/** Only for actions and route handlers, which can set cookies. */
export async function rememberRecovery(sessionId: string): Promise<void> {
  (await cookies()).set(RECOVERY_COOKIE, sessionId, { ...cookieSecurity(), maxAge: RECOVERY_SECONDS });
}

export async function forgetRecovery(): Promise<void> {
  (await cookies()).delete(RECOVERY_COOKIE);
}
