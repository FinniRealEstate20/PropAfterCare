import { NextResponse, type NextRequest } from 'next/server';
import createMiddleware from 'next-intl/middleware';
import { defaultLocale, locales } from './i18n/config';
import { BACKOFFICE_COOKIE, verifySessionToken } from './lib/auth/backoffice';

const intl = createMiddleware({
  locales: [...locales],
  defaultLocale,
  localeDetection: true
});

// /<locale>/admin/... außer der Login-Seite selbst
const ADMIN_PATH = /^\/([a-z]{2})\/admin(?:\/(?!login(?:\/|$)).*)?$/;

export default async function middleware(request: NextRequest) {
  const match = request.nextUrl.pathname.match(ADMIN_PATH);
  if (match) {
    const ok = await verifySessionToken(request.cookies.get(BACKOFFICE_COOKIE)?.value);
    if (!ok) {
      const url = request.nextUrl.clone();
      url.pathname = `/${match[1]}/admin/login`;
      url.search = `?next=${encodeURIComponent(request.nextUrl.pathname)}`;
      return NextResponse.redirect(url);
    }
  }
  return intl(request);
}

export const config = {
  matcher: ['/((?!api|_next|_vercel|.*\\..*).*)']
};
