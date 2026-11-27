// Fachliche API-Prüfungen. Jede Prüfung ist eine benannte Erwartung;
// das Ergebnis landet einzeln im Bericht.
import { client } from './http.mjs';

export const SECRETS = {
  BACKOFFICE_PASSWORD: 'checker-backoffice-pw',
  CRON_SECRET: 'checker-cron-secret'
};

/**
 * @param ctx.base       Basis-URL des laufenden Servers
 * @param ctx.mode       'file' | 'postgres'
 * @param ctx.restart    async () => neue base-URL (Server neu starten, Daten bleiben)
 * @param ctx.backdate   async (buyerId, milestoneId, days) => Zeitstempel zurückdatieren (Server gestoppt)
 */
export async function runApiChecks(ctx) {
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

  let base = ctx.base;
  let c = client(base);
  const julia = { 'pac-active-buyer': 'julia-m' };
  const cron = () => c.req('GET', '/api/cron/review-trigger', { headers: { authorization: `Bearer ${SECRETS.CRON_SECRET}` } });

  await check('Seiten antworten (200/307)', async () => {
    const pages = ['/de', '/de/welcome', '/de/onboarding', '/de/dashboard', '/de/documents', '/de/documents/gez', '/de/my-forms', '/de/chat', '/de/profile', '/de/broker', '/de/broker/reputation', '/de/broker/curators', '/de/admin/login'];
    const bad = [];
    for (const p of pages) {
      const r = await c.req('GET', p);
      if (r.status !== 200) bad.push(`${p}→${r.status}`);
    }
    expect(bad.length === 0, `Fehlerhafte Seiten: ${bad.join(', ')}`);
    return `${pages.length} Seiten ok`;
  });

  await check('Meilenstein speichern (eigener Käufer)', async () => {
    for (const m of ['uebergabe', 'grunderwerb', 'wohngebaeude']) {
      const r = await c.req('POST', '/api/milestones', { cookies: julia, body: { milestoneId: m, status: 'done' } });
      expect(r.status === 200 && r.json?.state?.doneAt, `${m}: HTTP ${r.status}`);
    }
  });

  await check('Fremder Meilenstein wird abgelehnt (400)', async () => {
    const r = await c.req('POST', '/api/milestones', { cookies: julia, body: { milestoneId: 'afa', status: 'done' } });
    expect(r.status === 400, `erwartet 400, bekam ${r.status}`);
  });

  await check('Chat markiert Nutzung server-seitig', async () => {
    const r = await c.req('POST', '/api/chat', { cookies: julia, body: { messages: [{ role: 'user', content: 'Welche Versicherungen brauche ich?' }] } });
    expect(r.status === 200 && r.json?.content, `Chat HTTP ${r.status}`);
    const s = await c.req('GET', '/api/milestones');
    expect(s.json?.chatUsage?.['julia-m'], 'chatUsage für julia-m fehlt');
  });

  await check('Cron ohne/mit falschem Secret gesperrt (401)', async () => {
    const a = await c.req('GET', '/api/cron/review-trigger');
    const b = await c.req('GET', '/api/cron/review-trigger', { headers: { authorization: 'Bearer falsch' } });
    expect(a.status === 401 && b.status === 401, `bekam ${a.status}/${b.status}`);
  });

  await check('Cron verschickt nichts vor Ablauf der 7 Tage', async () => {
    const r = await cron();
    expect(r.status === 200, `HTTP ${r.status}`);
    expect(!r.json.summary.sent, `unerwartet versendet: ${JSON.stringify(r.json.summary)}`);
    return JSON.stringify(r.json.summary);
  });

  await check('Manueller Versand ohne Zeitreise abgelehnt (409)', async () => {
    const r = await c.req('POST', '/api/review-requests', { body: { buyerId: 'julia-m' } });
    expect(r.status === 409, `erwartet 409, bekam ${r.status}`);
  });

  await check('Backoffice-Seite ohne Login → Weiterleitung', async () => {
    const r = await c.req('GET', '/de/admin/curation');
    expect(r.status === 307 && /\/de\/admin\/login/.test(r.location ?? ''), `bekam ${r.status} ${r.location}`);
  });

  await check('Gefälschtes Backoffice-Cookie wird verworfen', async () => {
    const r = await c.req('GET', '/de/admin/curation', { cookies: { 'pac-backoffice': '9999999999.deadbeef' } });
    expect(r.status === 307, `bekam ${r.status}`);
  });

  await check('Middleware-Bypass-Angriff (x-middleware-subrequest) wirkungslos', async () => {
    const payloads = ['middleware', 'src/middleware'].map(m => Array(5).fill(m).join(':'));
    for (const p of payloads) {
      const r = await c.req('GET', '/de/admin/curation', { headers: { 'x-middleware-subrequest': p } });
      expect(r.status !== 200, `Backoffice ohne Login erreichbar mit Header "${p}"`);
    }
  });

  let reportId;
  await check('Meldung anlegen + Doppelmeldung zusammenführen', async () => {
    const a = await c.req('POST', '/api/form-reports', { cookies: julia, body: { formId: 'gez', reason: 'link_broken', reportedBy: 'buyer' } });
    const b = await c.req('POST', '/api/form-reports', { cookies: julia, body: { formId: 'gez', reason: 'other', reportedBy: 'buyer' } });
    expect(a.status === 200 && b.json?.duplicate === true && b.json.report.id === a.json.report.id, 'Duplikat nicht erkannt');
    reportId = a.json.report.id;
    const bad = await c.req('POST', '/api/form-reports', { body: { formId: 'gibtsnicht', reason: 'other' } });
    expect(bad.status === 400, `unbekanntes Formular: ${bad.status}`);
  });

  await check('Formular mit offener Meldung zeigt „In Prüfung“', async () => {
    const r = await c.req('GET', '/de/documents/gez');
    expect(r.text.includes('Ein Hinweis zu diesem Formular'), 'Hinweisbanner fehlt');
  });

  await check('Entscheidung nur mit Backoffice-Login', async () => {
    const anon = await c.req('PATCH', '/api/form-reports', { body: { id: reportId, decision: 'confirmed' } });
    expect(anon.status === 401, `ohne Login: ${anon.status}`);
    const wrong = await c.req('POST', '/api/backoffice/session', { body: { password: 'falsch-falsch' } });
    expect(wrong.status === 401, `falsches Passwort: ${wrong.status}`);
    const login = await c.req('POST', '/api/backoffice/session', { body: { password: SECRETS.BACKOFFICE_PASSWORD } });
    expect(login.status === 200 && c.jar.has('pac-backoffice'), `Login: ${login.status}`);
    const page = await c.req('GET', '/de/admin/curation');
    expect(page.status === 200, `Backoffice-Seite mit Login: ${page.status}`);
    const ok = await c.req('PATCH', '/api/form-reports', { body: { id: reportId, decision: 'confirmed', note: 'Checker' } });
    expect(ok.status === 200 && ok.json.report.status === 'confirmed' && ok.json.report.points === 1, `PATCH: ${ok.status}`);
    const pts = await c.req('GET', '/api/form-reports?brokerId=thomas-k');
    expect(pts.json.points >= 1, 'Punkte nicht gutgeschrieben');
  });

  await check('Einreichung idempotent (gleicher Beleg)', async () => {
    const lukas = { 'pac-active-buyer': 'lukas-b' };
    const a = await c.req('POST', '/api/submissions', { cookies: lukas, body: { formId: 'gez', channel: 'inhouse', clientReceiptId: 'CHK-1', data: { a: 'b' } } });
    const b = await c.req('POST', '/api/submissions', { cookies: lukas, body: { formId: 'gez', channel: 'inhouse', clientReceiptId: 'CHK-1', status: 'confirmed' } });
    expect(a.json?.serverReceiptId && a.json.serverReceiptId === b.json?.serverReceiptId, 'Beleg-ID weicht ab');
    const list = await c.req('GET', '/api/submissions?buyerId=lukas-b');
    expect(list.json.count === 1 && list.json.items[0].status === 'confirmed', `Liste: ${JSON.stringify(list.json)}`);
  });

  await check('Lösch-Endpunkte respektieren Demo-Modus', async () => {
    const r = await c.req('DELETE', '/api/review-requests');
    const expected = ctx.mode === 'postgres' ? 403 : 200;
    expect(r.status === expected, `erwartet ${expected}, bekam ${r.status}`);
  });

  await check('Neustart: Daten bleiben erhalten + Cron versendet genau einmal', async () => {
    await ctx.backdate('julia-m', 'uebergabe', 8); // stoppt Server, datiert zurück
    base = await ctx.restart();
    c = client(base);
    const reps = await c.req('GET', '/api/form-reports');
    expect(reps.json.items.some(r => r.id === reportId && r.status === 'confirmed'), 'Meldung nach Neustart verloren');
    const first = await cron();
    expect(first.json?.summary?.sent === 1, `Lauf 1: ${JSON.stringify(first.json?.summary)}`);
    const second = await cron();
    expect(second.json?.summary?.duplicate === 1 && !second.json.summary.sent, `Lauf 2: ${JSON.stringify(second.json?.summary)}`);
    const list = await c.req('GET', '/api/review-requests');
    const rr = list.json.items.find(i => i.buyerId === 'julia-m');
    expect(rr?.source === 'cron', 'Anfrage nicht als cron markiert');
    return `${rr.id} (${rr.delivery})`;
  });

  return { results, base };
}
