// Funktions-Prüfungen: Bewertungs-Trigger, Mitkuration, Backoffice (Demo-Modus).
import { SECRETS } from './api-checks.mjs';

const DAY = 86_400_000;
const ownUseDone = ['auflassung', 'faelligkeit', 'kaufpreis', 'grunderwerb', 'uebergabe'].map(id => ({ id, status: 'done' }));

export const featureChecks = [
  async ({ check, expect, c }) => {
    await check('Trigger (Demo): verweigert vor Ablauf der 7 Tage (409)', async () => {
      const r = await c.req('POST', '/api/review-requests', {
        body: { buyerId: 'julia-m', milestones: ownUseDone, movedInAt: new Date().toISOString(), aiChatUsed: true }
      });
      expect(r.status === 409, `erwartet 409, bekam ${r.status}`);
      expect(r.json?.conditions?.find(x => x.key === 'movedIn')?.met === false, 'Einzugs-Bedingung nicht als offen gemeldet');
    });

    await check('Trigger (Demo): versendet nach 7 Tagen genau einmal, nur als Vorschau', async () => {
      const body = { buyerId: 'julia-m', milestones: ownUseDone, movedInAt: new Date(Date.now() - 8 * DAY).toISOString(), aiChatUsed: true };
      const a = await c.req('POST', '/api/review-requests', { body });
      expect(a.status === 200 && a.json?.request?.delivery === 'preview', `1. Versand: ${a.status} ${a.text.slice(0, 120)}`);
      const b = await c.req('POST', '/api/review-requests', { body });
      expect(b.json?.duplicate === true && b.json.request.id === a.json.request.id, 'zweiter Versand nicht als Duplikat erkannt');
      const list = await c.req('GET', '/api/review-requests');
      expect(list.json?.mode === 'demo' && list.json.items.some(i => i.id === a.json.request.id), 'Anfrage fehlt in der Liste');
      return a.json.request.id;
    });

    await check('Trigger (Demo): Zeitreise nur bis +60 Tage', async () => {
      const r = await c.req('POST', '/api/review-requests', {
        body: { buyerId: 'lukas-b', milestones: [{ id: 'uebergabe', status: 'done' }, ...ownUseDone], movedInAt: new Date().toISOString(), aiChatUsed: true, simulatedNow: new Date(Date.now() + 365 * DAY).toISOString() }
      });
      expect(r.status === 409, `manipulierte Uhr akzeptiert (${r.status})`);
    });

    await check('Trigger: Mail-Vorschau für Beispiel-Käufer', async () => {
      const r = await c.req('GET', '/api/review-requests?preview=julia-m');
      expect(r.status === 200 && /Google/.test(r.json?.email?.html ?? ''), `Vorschau: ${r.status}`);
      const bad = await c.req('GET', '/api/review-requests?preview=unbekannt');
      expect(bad.status === 404, `unbekannter Käufer: ${bad.status}`);
    });

    await check('Bewertungs-Cron: Secret nötig, ohne Supabase sauber übersprungen', async () => {
      const a = await c.req('GET', '/api/cron/review-trigger');
      const b = await c.req('GET', '/api/cron/review-trigger', { headers: { authorization: 'Bearer falsch' } });
      expect(a.status === 401 && b.status === 401, `ohne/falsches Secret: ${a.status}/${b.status}`);
      const ok = await c.req('GET', '/api/cron/review-trigger', { headers: { authorization: `Bearer ${SECRETS.CRON_SECRET}` } });
      expect(ok.status === 200 && ok.json?.skipped === 'supabase_not_configured', `mit Secret: ${ok.status} ${ok.text.slice(0, 100)}`);
    });
  },

  async ({ check, expect, c }) => {
    let reportId;
    let startPoints;
    await check('Mitkuration: Meldung + Doppelmeldung + ungültiges Formular', async () => {
      startPoints = (await c.req('GET', '/api/form-reports')).json?.standing?.quarterPoints;
      const a = await c.req('POST', '/api/form-reports', { cookies: { 'pac-active-buyer': 'julia-m' }, body: { formId: 'gez', reason: 'link_broken', reportedBy: 'buyer' } });
      const b = await c.req('POST', '/api/form-reports', { body: { formId: 'gez', reason: 'other' } });
      expect(a.status === 200 && a.json?.report?.status === 'under_review', `Meldung: ${a.status}`);
      expect(b.json?.duplicate === true && b.json.report.id === a.json.report.id, 'Duplikat nicht erkannt');
      reportId = a.json.report.id;
      const bad = await c.req('POST', '/api/form-reports', { body: { formId: 'gibtsnicht', reason: 'other' } });
      const badReason = await c.req('POST', '/api/form-reports', { body: { formId: 'gez', reason: 'quatsch' } });
      expect(bad.status === 400 && badReason.status === 400, `Validierung: ${bad.status}/${badReason.status}`);
      return reportId;
    });

    await check('Mitkuration: Formular zeigt „In Prüfung“ (Detail + Hub)', async () => {
      const d = await c.req('GET', '/de/documents/gez');
      expect(d.text.includes('Ein Hinweis zu diesem Formular'), 'Hinweis auf Detailseite fehlt');
      const h = await c.req('GET', '/de/documents');
      expect(/In Prüfung/.test(h.text), 'Hinweis im Formular-Hub fehlt');
    });

    await check('Backoffice: Seite und Daten ohne Login gesperrt', async () => {
      const page = await c.req('GET', '/de/admin/curation');
      expect(page.status === 307 && /\/de\/admin\/login/.test(page.location ?? ''), `Seite: ${page.status} ${page.location}`);
      for (const h of ['middleware', 'src/middleware'].map(m => Array(5).fill(m).join(':'))) {
        const r = await c.req('GET', '/de/admin/curation', { headers: { 'x-middleware-subrequest': h } });
        expect(r.status !== 200, `Bypass mit "${h}" erfolgreich`);
      }
      const forged = await c.req('GET', '/de/admin/curation', { cookies: { 'pac-backoffice': '9999999999.deadbeef' } });
      expect(forged.status === 307, `gefälschtes Cookie: ${forged.status}`);
      const list = await c.req('GET', '/api/form-reports?scope=backoffice');
      const patch = await c.req('PATCH', '/api/form-reports', { body: { id: reportId, decision: 'confirmed' } });
      expect(list.status === 401 && patch.status === 401, `API ohne Login: ${list.status}/${patch.status}`);
    });

    await check('Backoffice: Login, Entscheidung, Punkte', async () => {
      const wrong = await c.req('POST', '/api/backoffice/session', { body: { password: 'falsch-falsch' } });
      expect(wrong.status === 401, `falsches Passwort: ${wrong.status}`);
      const login = await c.req('POST', '/api/backoffice/session', { body: { password: SECRETS.BACKOFFICE_PASSWORD } });
      expect(login.status === 200 && c.jar.has('pac-backoffice'), `Login: ${login.status}`);
      const page = await c.req('GET', '/de/admin/curation');
      expect(page.status === 200, `Backoffice-Seite mit Login: ${page.status}`);
      const list = await c.req('GET', '/api/form-reports?scope=backoffice');
      expect(list.json?.items?.some(r => r.id === reportId), 'Meldung fehlt in der Backoffice-Liste');
      const ok = await c.req('PATCH', '/api/form-reports', { body: { id: reportId, decision: 'confirmed', note: 'Prüf-Bot' } });
      expect(ok.status === 200 && ok.json?.report?.points === 1, `Entscheidung: ${ok.status}`);
      const again = await c.req('PATCH', '/api/form-reports', { body: { id: reportId, decision: 'rejected' } });
      expect(again.json?.report?.status === 'confirmed', 'Entscheidung ließ sich nachträglich ändern');
      const pts = (await c.req('GET', '/api/form-reports')).json?.standing?.quarterPoints;
      expect(pts === startPoints + 1, `Punkte ${startPoints} → ${pts}, erwartet +1`);
      await c.req('DELETE', '/api/backoffice/session');
      expect(!c.jar.has('pac-backoffice'), 'Abmelden entfernt Sitzung nicht');
    });

    await check('Demo-Reset-Endpunkte im Demo-Modus erlaubt', async () => {
      for (const u of ['/api/review-requests', '/api/form-reports']) {
        const r = await c.req('DELETE', u);
        expect(r.status === 200, `${u}: ${r.status}`);
      }
    });
  }
];
