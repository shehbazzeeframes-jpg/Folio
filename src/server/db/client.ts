// The database, as the person making this request. Row level security decides what they reach.
import { createServerClient } from '@supabase/ssr';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { cookieSecurity, databaseSettings } from './settings';

/**
 * For requests that must leave the browser as it was: no cookie is read or written, and any
 * session lives only as long as this object. Not PKCE, which stores a cookie per request and so
 * would let the answers for a known and an unknown address differ. Null as for createClient.
 */
export function createDetachedClient() {
  const settings = databaseSettings();
  if (!settings) return null;
  return createSupabaseClient(settings.url, settings.anonKey, {
    auth: { flowType: 'implicit', persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

/** Null when the database's settings are not known, which reads as "not running". */
export async function createClient() {
  // Read first: it also tells Next.js that the caller renders per request, never at build time.
  const jar = await cookies();
  const settings = databaseSettings();
  if (!settings) return null;
  return createServerClient(settings.url, settings.anonKey, {
    cookieOptions: cookieSecurity(),
    cookies: {
      getAll: () => jar.getAll(),
      setAll(toSet) {
        try {
          for (const { name, value, options } of toSet) jar.set(name, value, options);
        } catch {
          // A page cannot set cookies while it renders. src/proxy.ts has already refreshed them.
        }
      },
    },
  });
}
