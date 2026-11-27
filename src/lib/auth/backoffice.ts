/**
 * Backoffice-Sitzung (Edge- und Node-kompatibel, nur Web Crypto).
 *
 * Passwort aus BACKOFFICE_PASSWORD. Nach erfolgreichem Login wird ein
 * signiertes Cookie `<ablauf>.<hmac>` gesetzt (HMAC-SHA256, Schlüssel =
 * Passwort). Ändert sich das Passwort, sind alle Sitzungen ungültig.
 * Ohne BACKOFFICE_PASSWORD ist das Backoffice komplett gesperrt.
 */

export const BACKOFFICE_COOKIE = 'pac-backoffice';
export const SESSION_TTL_SECONDS = 12 * 60 * 60;

const encoder = new TextEncoder();

function getSecret(): string | null {
  const pw = process.env.BACKOFFICE_PASSWORD;
  return pw && pw.length >= 8 ? pw : null;
}

export function isBackofficeConfigured(): boolean {
  return getSecret() !== null;
}

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  return Array.from(new Uint8Array(sig), b => b.toString(16).padStart(2, '0')).join('');
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Vergleicht über HMAC, damit Länge/Inhalt des Passworts nicht per Timing leaken. */
export async function checkPassword(candidate: string): Promise<boolean> {
  const secret = getSecret();
  if (!secret) return false;
  const [a, b] = await Promise.all([
    hmacHex(secret, `pw:${candidate}`),
    hmacHex(secret, `pw:${secret}`)
  ]);
  return timingSafeEqual(a, b);
}

export async function createSessionToken(now = Date.now()): Promise<string> {
  const secret = getSecret();
  if (!secret) throw new Error('BACKOFFICE_PASSWORD nicht gesetzt');
  const exp = Math.floor(now / 1000) + SESSION_TTL_SECONDS;
  return `${exp}.${await hmacHex(secret, `session:${exp}`)}`;
}

export async function verifySessionToken(token: string | undefined | null): Promise<boolean> {
  const secret = getSecret();
  if (!secret || !token) return false;
  const [expStr, sig] = token.split('.');
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || !sig || exp * 1000 < Date.now()) return false;
  return timingSafeEqual(sig, await hmacHex(secret, `session:${exp}`));
}

function readCookie(header: string | null, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(/;\s*/)) {
    const eq = part.indexOf('=');
    if (eq > 0 && part.slice(0, eq) === name) return decodeURIComponent(part.slice(eq + 1));
  }
  return undefined;
}

/** Für API-Routen: prüft das Sitzungs-Cookie eines eingehenden Requests. */
export function isBackofficeRequest(request: Request): Promise<boolean> {
  return verifySessionToken(readCookie(request.headers.get('cookie'), BACKOFFICE_COOKIE));
}
