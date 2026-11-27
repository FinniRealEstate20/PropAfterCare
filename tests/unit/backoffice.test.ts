import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkPassword, createSessionToken, isBackofficeConfigured, verifySessionToken } from '@/lib/auth/backoffice';

afterEach(() => vi.unstubAllEnvs());

describe('Backoffice-Sitzung', () => {
  it('ist ohne (ausreichend langes) Passwort gesperrt', async () => {
    vi.stubEnv('BACKOFFICE_PASSWORD', 'kurz');
    expect(isBackofficeConfigured()).toBe(false);
    expect(await checkPassword('kurz')).toBe(false);
    expect(await verifySessionToken('123.abc')).toBe(false);
  });

  it('prüft das Passwort', async () => {
    vi.stubEnv('BACKOFFICE_PASSWORD', 'richtiges-passwort');
    expect(await checkPassword('richtiges-passwort')).toBe(true);
    expect(await checkPassword('falsches-passwort')).toBe(false);
  });

  it('akzeptiert eigene Tokens und verwirft manipulierte, abgelaufene und fremde', async () => {
    vi.stubEnv('BACKOFFICE_PASSWORD', 'richtiges-passwort');
    const token = await createSessionToken();
    expect(await verifySessionToken(token)).toBe(true);
    const [exp, sig] = token.split('.');
    expect(await verifySessionToken(`${Number(exp) + 3600}.${sig}`)).toBe(false);
    expect(await verifySessionToken(await createSessionToken(Date.now() - 13 * 3600_000))).toBe(false);
    vi.stubEnv('BACKOFFICE_PASSWORD', 'anderes-passwort');
    expect(await verifySessionToken(token)).toBe(false);
  });
});
