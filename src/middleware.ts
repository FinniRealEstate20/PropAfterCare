import { NextResponse, type NextRequest } from 'next/server';
import createIntlMiddleware from 'next-intl/middleware';

import { defaultLocale, locales } from './i18n/config';
import { updateSupabaseSession } from './lib/supabase/middleware';
import { BACKOFFICE_COOKIE, verifySessionToken } from './lib/auth/backoffice';

const intl = createIntlMiddleware({
  locales: [...locales],
  defaultLocale,
  localeDetection: true,
});

// /<locale>/admin/... außer der Login-Seite (Backoffice, eigenes Passwort)
const ADMIN_PATH = /^\/([a-z]{2})\/admin(?:\/(?!login(?:\/|$)).*)?$/;

export async function middleware(request: NextRequest) {
  const admin = request.nextUrl.pathname.match(ADMIN_PATH);
  if (admin && !(await verifySessionToken(request.cookies.get(BACKOFFICE_COOKIE)?.value))) {
    const url = request.nextUrl.clone();
    url.pathname = `/${admin[1]}/admin/login`;
    url.search = `?next=${encodeURIComponent(request.nextUrl.pathname)}`;
    return NextResponse.redirect(url);
  }
  const response = intl(request) ?? NextResponse.next({ request });
  return updateSupabaseSession(request, response);
}

export const config = {
  matcher: ['/((?!api|_next|_vercel|.*\\..*).*)'],
};
