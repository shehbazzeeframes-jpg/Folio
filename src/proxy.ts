// Keeps the session fresh: pages cannot set cookies while they render, so an expiring token is
// renewed here. It protects nothing by itself; every page, action and route checks the user.
import { createServerClient } from '@supabase/ssr';
import { type NextRequest, NextResponse } from 'next/server';
import { cookieSecurity, databaseSettings } from './server/db/settings';

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const settings = databaseSettings();
  if (!settings) return response;

  const supabase = createServerClient(settings.url, settings.anonKey, {
    cookieOptions: cookieSecurity(),
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(toSet, headers) {
        // To this request, so the page sees the new session, and to the browser.
        for (const { name, value } of toSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of toSet) response.cookies.set(name, value, options);
        for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
      },
    },
  });

  try {
    await supabase.auth.getClaims();
  } catch {
    // A damaged cookie or an unreachable database: the page finds no user and says what is wrong.
  }
  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)'],
};
