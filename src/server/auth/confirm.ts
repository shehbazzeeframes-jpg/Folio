// The emailed links: confirm a new account, or open a password reset.
import { createClient } from '../db/client';
import { forgetRecovery, rememberRecovery } from './session';

const FAILED = '/sign-in?link=expired';

/** Verifies a link's token, which sets the session, and says where to go next. */
export async function confirmLink(tokenHash: string | null, type: string | null): Promise<string> {
  if (!tokenHash || (type !== 'email' && type !== 'recovery')) return FAILED;
  const supabase = await createClient();
  if (!supabase) return FAILED;
  const { data, error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
  if (error || !data.session) return FAILED;
  if (type === 'email') {
    await forgetRecovery();
    return '/';
  }
  const claims = (await supabase.auth.getClaims(data.session.access_token)).data?.claims;
  if (!claims) return FAILED;
  await rememberRecovery(claims.session_id);
  return '/reset-password';
}
