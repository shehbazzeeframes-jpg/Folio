// Where the database and the app are. Server only: nothing here may reach the browser.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** The database's address and public key, or null when none are known. */
export function databaseSettings(): { url: string; anonKey: string } | null {
  let url = process.env.SUPABASE_URL;
  let anonKey = process.env.SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    // "npm run db:start" writes the local database's settings here.
    try {
      const file = readFileSync(join(process.cwd(), 'supabase', '.temp', 'folio.env'), 'utf8');
      url = file.match(/^SUPABASE_URL=(.+)$/m)?.[1]?.trim();
      anonKey = file.match(/^SUPABASE_ANON_KEY=(.+)$/m)?.[1]?.trim();
    } catch {
      return null;
    }
  }
  return url && anonKey ? { url, anonKey } : null;
}

/** The app's own address, used for emailed links. Never taken from a request. */
export function appUrl(): string {
  return new URL(process.env.APP_URL || 'http://localhost:3000').origin;
}

/** For the cookies that hold a session: kept from scripts in the page, since only the server reads them. */
export function cookieSecurity() {
  return { path: '/', sameSite: 'lax' as const, httpOnly: true, secure: appUrl().startsWith('https:') };
}
