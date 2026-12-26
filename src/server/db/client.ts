// The database, as the person making this request. Row level security decides what they reach.
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { cookieSecurity, databaseSettings } from './settings';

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
