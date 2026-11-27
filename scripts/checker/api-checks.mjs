// Fachliche HTTP-Prüfungen gegen einen laufenden Server im Demo-Modus
// (ohne Supabase-Konfiguration). Jede Prüfung ist eine benannte Erwartung.
import { client } from './http.mjs';

export const SECRETS = {
  CRON_SECRET: 'checker-cron-secret',
  BACKOFFICE_PASSWORD: 'checker-backoffice-pw'
};

const PUBLIC_PAGES = [
  '/de', '/de/welcome', '/de/onboarding', '/de/dashboard', '/de/milestones', '/de/documents',
  '/de/documents/gez', '/de/my-forms', '/de/chat', '/de/profile', '/de/demo', '/de/login',
  '/de/signup/broker', '/de/signup/buyer', '/de/broker', '/de/broker/reputation', '/de/broker/curators'
];
const PROTECTED_PAGES = ['/de/dsgvo', '/de/broker/invitations', '/de/broker/billing'];

export async function runApiChecks(ctx, extraChecks = []) {
  const results = [];
  const check = async (name, fn) => {
    const started = Date.now();
    try {
      const detail = await fn();
      results.push({ name, pass: true, detail: detail ?? '', ms: Date.now() - started });
    } catch (err) {
      results.push({ name, pass: false, detail: err.message, ms: Date.now() - started });
    }
  };
  const expect = (cond, msg) => {
    if (!cond) throw new Error(msg);
  };
  const c = client(ctx.base);

  await check('Öffentliche Seiten antworten mit 200', async () => {
    const bad = [];
    for (const p of PUBLIC_PAGES) {
      const r = await c.req('GET', p);
      if (r.status !== 200) bad.push(`${p}→${r.status}`);
    }
    expect(bad.length === 0, `Fehlerhafte Seiten: ${bad.join(', ')}`);
    return `${PUBLIC_PAGES.length} Seiten ok`;
  });

  await check('Geschützte Seiten leiten ohne Login zum Login', async () => {
    const bad = [];
    for (const p of PROTECTED_PAGES) {
      const r = await c.req('GET', p);
      if (r.status !== 307 || !/\/de\/login/.test(r.location ?? '')) bad.push(`${p}→${r.status} ${r.location ?? ''}`);
    }
    expect(bad.length === 0, bad.join(', '));
  });

  await check('Middleware-Bypass-Angriff (x-middleware-subrequest) wirkungslos', async () => {
    const payloads = ['middleware', 'src/middleware'].map(m => Array(5).fill(m).join(':'));
    for (const p of PROTECTED_PAGES) {
      for (const h of payloads) {
        const r = await c.req('GET', p, { headers: { 'x-middleware-subrequest': h } });
        expect(r.status !== 200, `${p} ohne Login erreichbar mit Header "${h}"`);
      }
    }
  });

  await check('Einreichung (Demo) idempotent über clientReceiptId', async () => {
    const lukas = { 'pac-active-buyer': 'lukas-b' };
    const body = { formId: 'gez', channel: 'inhouse', clientReceiptId: `CHK-${Date.now()}`, data: { a: 'b' } };
    const a = await c.req('POST', '/api/submissions', { cookies: lukas, body });
    const b = await c.req('POST', '/api/submissions', { cookies: lukas, body: { ...body, status: 'confirmed' } });
    expect(a.status === 200 && a.json?.serverReceiptId, `POST: ${a.status} ${a.text.slice(0, 120)}`);
    expect(b.json?.serverReceiptId === a.json.serverReceiptId, 'Beleg-ID weicht beim zweiten Senden ab');
  });

  await check('Einreichung mit fehlenden Feldern abgelehnt (400)', async () => {
    const r = await c.req('POST', '/api/submissions', { body: { formId: 'gez' } });
    expect(r.status === 400, `erwartet 400, bekam ${r.status}`);
  });

  await check('KI-Chat antwortet (Demo-Modus ohne API-Key)', async () => {
    const r = await c.req('POST', '/api/chat', { body: { messages: [{ role: 'user', content: 'Welche Versicherungen brauche ich?' }] } });
    expect(r.status === 200 && r.json?.content?.length > 20, `Chat: ${r.status}`);
    const bad = await c.req('POST', '/api/chat', { body: { messages: [] } });
    expect(bad.status === 400, `leere Anfrage: ${bad.status}`);
  });

  await check('Lösch-Cron ohne/mit falschem Secret verweigert', async () => {
    const a = await c.req('GET', '/api/cron/data-delete');
    const b = await c.req('GET', '/api/cron/data-delete', { headers: { authorization: 'Bearer falsch' } });
    expect(a.status === 401 && b.status === 401, `bekam ${a.status}/${b.status}`);
  });

  await check('Stripe-Checkout ohne Login verweigert', async () => {
    const r = await c.req('POST', '/api/stripe/checkout', { body: {} });
    expect(r.status === 401 || r.status === 403, `bekam ${r.status}`);
  });

  await check('Adress-Suche liefert Vorschläge (live oder Fallback)', async () => {
    const r = await c.req('GET', '/api/lookup/address?q=Hauptstra%C3%9Fe%2042%20Paderborn');
    const items = r.json?.items ?? r.json?.results ?? r.json?.suggestions ?? [];
    expect(r.status === 200 && Array.isArray(items) && items.length > 0, `Status ${r.status}, ${JSON.stringify(r.json)?.slice(0, 120)}`);
  });

  for (const extra of extraChecks) await extra({ check, expect, c, ctx });
  return { results };
}
