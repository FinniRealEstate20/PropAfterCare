import { NextResponse } from 'next/server';
import {
  BACKOFFICE_COOKIE,
  SESSION_TTL_SECONDS,
  checkPassword,
  createSessionToken,
  isBackofficeConfigured,
  isBackofficeRequest
} from '@/lib/auth/backoffice';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Einfache Bremse gegen Durchprobieren: max. 5 Fehlversuche pro IP und Minute.
const WINDOW_MS = 60_000;
const MAX_FAILURES = 5;
function failures(): Map<string, number[]> {
  const g = globalThis as unknown as { __pacLoginFailures?: Map<string, number[]> };
  return (g.__pacLoginFailures ??= new Map());
}
function clientIp(request: Request): string {
  return request.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'local';
}

export async function GET(request: Request) {
  return NextResponse.json({
    configured: isBackofficeConfigured(),
    authenticated: await isBackofficeRequest(request)
  });
}

export async function POST(request: Request) {
  if (!isBackofficeConfigured()) {
    return NextResponse.json({ error: 'not_configured' }, { status: 503 });
  }
  const ip = clientIp(request);
  const now = Date.now();
  const recent = (failures().get(ip) ?? []).filter(t => now - t < WINDOW_MS);
  if (recent.length >= MAX_FAILURES) {
    return NextResponse.json({ error: 'too_many_attempts' }, { status: 429 });
  }

  const body = (await request.json().catch(() => null)) as { password?: string } | null;
  const ok = typeof body?.password === 'string' && (await checkPassword(body.password));
  if (!ok) {
    failures().set(ip, [...recent, now]);
    return NextResponse.json({ error: 'invalid_password' }, { status: 401 });
  }
  failures().delete(ip);

  const res = NextResponse.json({ ok: true });
  res.cookies.set(BACKOFFICE_COOKIE, await createSessionToken(), {
    httpOnly: true,
    sameSite: 'strict',
    secure: process.env.NODE_ENV === 'production' && !process.env.PAC_INSECURE_COOKIES,
    path: '/',
    maxAge: SESSION_TTL_SECONDS
  });
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(BACKOFFICE_COOKIE, '', { path: '/', maxAge: 0 });
  return res;
}
