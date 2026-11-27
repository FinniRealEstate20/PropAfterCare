// Browser-Prüfung der Demo-Strecke mit zwei getrennten Browser-Kontexten
// (simuliert Käufer- und Makler-Gerät). Nur im Demo-Modus (Zeitreise nötig).
import { chromium } from 'playwright';

export async function runE2E({ base, screenshotDir }) {
  const results = [];
  const pageErrors = [];
  const browser = await chromium.launch();
  const check = async (name, fn) => {
    try {
      results.push({ name, pass: true, detail: (await fn()) ?? '' });
    } catch (err) {
      results.push({ name, pass: false, detail: err.message.split('\n')[0] });
    }
  };
  try {
    const buyerCtx = await browser.newContext();
    const brokerCtx = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
    const buyer = await buyerCtx.newPage();
    const broker = await brokerCtx.newPage();
    for (const [who, p] of [['Käufer', buyer], ['Makler', broker]]) {
      p.on('pageerror', e => pageErrors.push(`${who}: ${e.message}`));
    }
    const progress = async () =>
      (await broker.locator('article', { hasText: 'Julia' }).first().innerText()).match(/(\d+)\/(\d+) erledigt/)?.[1];

    await check('E2E: Gründer-Karussell (Pfeil + Punkte)', async () => {
      await buyer.goto(base + '/de');
      await buyer.locator('#founder').scrollIntoViewIfNeeded();
      const activeName = () =>
        buyer.evaluate(() => document.querySelector('#founder article[aria-hidden="false"]')?.getAttribute('aria-label') ?? '');
      if (!/Wenzel/.test(await activeName())) throw new Error(`Start-Folie: ${await activeName()}`);
      await buyer.getByRole('button', { name: 'Nächste Person' }).click();
      await buyer.waitForTimeout(600);
      if (!/Hagedorn/.test(await activeName())) throw new Error(`Nach „weiter“: ${await activeName()}`);
      await buyer.getByRole('tab', { name: /Wenzel/ }).click();
      await buyer.waitForTimeout(600);
      if (!/Wenzel/.test(await activeName())) throw new Error(`Nach Punkt-Klick: ${await activeName()}`);
      return 'Finn → Patrick → Finn';
    });

    await check('E2E: Cockpit-Live-Sync zwischen zwei Geräten', async () => {
      await broker.goto(base + '/de/broker');
      await broker.waitForTimeout(1500);
      const before = Number(await progress());
      await buyer.goto(base + '/de/dashboard');
      await buyer.waitForTimeout(800);
      for (const t of ['Übergabeprotokoll', 'Grunderwerbsteuer', 'Wohngebäude']) {
        await buyer.locator('[role=button]', { hasText: t }).first().click();
        await buyer.waitForTimeout(200);
      }
      await broker.waitForTimeout(5500);
      const after = Number(await progress());
      if (after !== before + 3) throw new Error(`Cockpit zeigt ${after}, erwartet ${before + 3}`);
      return `${before} → ${after}`;
    });

    await check('E2E: Chat im Browser', async () => {
      await buyer.goto(base + '/de/chat');
      await buyer.waitForTimeout(600);
      await buyer.locator('input, textarea').last().fill('Welche Versicherungen brauche ich?');
      await buyer.keyboard.press('Enter');
      await buyer.waitForTimeout(1500);
    });

    await check('E2E: Bewertungs-Trigger mit Zeitreise + Mail-Vorschau', async () => {
      await broker.goto(base + '/de/broker/reputation');
      await broker.waitForTimeout(1500);
      const card = broker.locator('article', { hasText: 'Julia' }).filter({ hasText: 'Eingezogen' });
      await broker.getByRole('button', { name: '+7 Tage' }).click();
      await broker.waitForTimeout(500);
      await card.getByRole('button', { name: 'Anfrage senden' }).click();
      await broker.waitForTimeout(1500);
      const text = await card.innerText();
      if (!/Anfrage (protokolliert|zugestellt)/.test(text)) throw new Error(`Status: ${text.split('\n')[1]}`);
      await card.getByRole('button', { name: 'Mail-Vorschau' }).click();
      await broker.waitForTimeout(500);
      if ((await broker.locator('[role=dialog]').count()) !== 1) throw new Error('Mail-Vorschau öffnet nicht');
      await broker.keyboard.press('Escape');
      await broker.screenshot({ path: `${screenshotDir}/reputation.png`, fullPage: true });
    });

    await check('E2E: Formular melden + Backoffice-Login + Punkte', async () => {
      await buyer.goto(base + '/de/documents/wasser');
      await buyer.waitForTimeout(600);
      await buyer.getByRole('button', { name: /Formular nicht aktuell/ }).click();
      await buyer.getByLabel('Neue Formular-Version im Umlauf').check();
      await buyer.getByRole('button', { name: 'Melden' }).click();
      await buyer.waitForTimeout(1000);
      if ((await buyer.locator('text=/Meldung KUR-/').count()) === 0) throw new Error('Keine Bestätigung nach Meldung');
      await broker.goto(base + '/de/admin/curation');
      await broker.fill('#bo-pw', process.env.CHECKER_BACKOFFICE_PASSWORD);
      await broker.click('button[type=submit]');
      await broker.waitForURL('**/admin/curation', { timeout: 10_000 });
      await broker.waitForTimeout(800);
      await broker.getByRole('button', { name: /Bestätigen/ }).first().click();
      await broker.waitForTimeout(800);
      await broker.goto(base + '/de/broker/curators');
      await broker.waitForTimeout(1200);
      await broker.screenshot({ path: `${screenshotDir}/curators.png`, fullPage: true });
      if ((await broker.locator('text=Bestätigt · +1 Punkt').count()) === 0) throw new Error('Bestätigte Meldung nicht im Kuratoren-Cockpit');
    });

    results.push({
      name: 'E2E: keine JavaScript-Fehler in den Seiten',
      pass: pageErrors.length === 0,
      detail: pageErrors.slice(0, 5).join(' | ')
    });
  } finally {
    await browser.close();
  }
  return results;
}
