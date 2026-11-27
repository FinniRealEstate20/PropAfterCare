// Browser-Prüfungen der Demo-Strecke (Playwright, Chromium).
import { chromium, devices } from 'playwright';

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
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
    const page = await ctx.newPage();
    page.on('pageerror', e => pageErrors.push(`Desktop: ${e.message}`));

    await check('E2E: Gründer-Karussell (Pfeil + Punkte)', async () => {
      await page.goto(base + '/de');
      await page.locator('#founder').scrollIntoViewIfNeeded();
      const active = () =>
        page.evaluate(() => document.querySelector('#founder article[aria-hidden="false"]')?.getAttribute('aria-label') ?? '');
      if (!/Wenzel/.test(await active())) throw new Error(`Start-Folie: ${await active()}`);
      await page.getByRole('button', { name: 'Nächste Person' }).click();
      await page.waitForTimeout(600);
      if (!/Hagedorn/.test(await active())) throw new Error(`Nach „weiter“: ${await active()}`);
      await page.locator('#founder').screenshot({ path: `${screenshotDir}/founder.png` });
      await page.getByRole('tab', { name: /Wenzel/ }).click();
      await page.waitForTimeout(600);
      if (!/Wenzel/.test(await active())) throw new Error(`Nach Punkt-Klick: ${await active()}`);
      return 'Finn → Patrick → Finn';
    });

    await check('E2E: Meilenstein abhaken bleibt nach Neuladen erhalten (Demo)', async () => {
      await page.goto(base + '/de/milestones');
      await page.waitForTimeout(800);
      const card = page.locator('[role=button]', { hasText: 'Grunderwerbsteuer' }).first();
      if ((await card.count()) === 0) throw new Error('Meilenstein „Grunderwerbsteuer“ nicht gefunden');
      const before = await page.evaluate(() => localStorage.getItem('pac:milestones:v1') ?? '');
      await card.click();
      await page.waitForTimeout(400);
      const after = await page.evaluate(() => localStorage.getItem('pac:milestones:v1') ?? '');
      if (after === before) throw new Error('Klick hat keinen Status gespeichert');
      await page.reload();
      await page.waitForTimeout(800);
      const persisted = await page.evaluate(() => localStorage.getItem('pac:milestones:v1') ?? '');
      if (persisted !== after) throw new Error('Status nach Neuladen verloren');
    });

    await check('E2E: Formular-Hub zeigt Formulare', async () => {
      await page.goto(base + '/de/documents');
      await page.waitForTimeout(600);
      const n = await page.locator('a[href*="/de/documents/"]').count();
      if (n < 5) throw new Error(`nur ${n} Formular-Links`);
      return `${n} Formular-Links`;
    });

    await check('E2E: Startseite auf dem Handy ohne horizontales Scrollen', async () => {
      const m = await browser.newContext({ ...devices['iPhone 13'] });
      const p = await m.newPage();
      p.on('pageerror', e => pageErrors.push(`Handy: ${e.message}`));
      await p.goto(base + '/de');
      await p.waitForTimeout(800);
      const overflow = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      await p.screenshot({ path: `${screenshotDir}/mobile-home.png` });
      await m.close();
      if (overflow > 2) throw new Error(`Seite ist ${overflow}px breiter als der Bildschirm`);
    });

    await check('E2E: Bewertungs-Trigger mit Zeitreise + Mail-Vorschau', async () => {
      await page.goto(base + '/de/milestones');
      await page.waitForTimeout(800);
      for (const t of ['Übergabeprotokoll', 'Wohngebäude']) {
        const card = page.locator('[role=button]', { hasText: t }).first();
        if ((await card.count()) === 0) throw new Error(`Meilenstein „${t}“ nicht gefunden`);
        await card.click();
        await page.waitForTimeout(200);
      }
      await page.goto(base + '/de/broker/reputation');
      await page.waitForTimeout(1500);
      const card = page.locator('article', { hasText: 'Julia' }).filter({ hasText: 'Eingezogen' });
      await page.getByRole('button', { name: '+7 Tage' }).click();
      await page.waitForTimeout(500);
      const before = await card.innerText();
      if (!/Bereit zum Versand/.test(before)) throw new Error(`nicht bereit: ${before.replace(/\n/g, ' | ').slice(0, 200)}`);
      await card.getByRole('button', { name: 'Anfrage senden' }).click();
      await page.waitForTimeout(1500);
      if (!/Anfrage protokolliert/.test(await card.innerText())) throw new Error('Status nach Versand nicht aktualisiert');
      await card.getByRole('button', { name: 'Mail-Vorschau' }).click();
      await page.waitForTimeout(500);
      if ((await page.locator('[role=dialog]').count()) !== 1) throw new Error('Mail-Vorschau öffnet nicht');
      await page.keyboard.press('Escape');
      await page.screenshot({ path: `${screenshotDir}/reputation.png`, fullPage: true });
    });

    await check('E2E: Formular melden + Backoffice-Login + Punkte', async () => {
      await page.goto(base + '/de/documents/wasser');
      await page.waitForTimeout(600);
      await page.getByRole('button', { name: /Formular nicht aktuell/ }).click();
      await page.getByLabel('Neue Formular-Version im Umlauf').check();
      await page.getByRole('button', { name: 'Melden' }).click();
      await page.waitForTimeout(1000);
      if ((await page.locator('text=/Meldung KUR-/').count()) === 0) throw new Error('Keine Bestätigung nach Meldung');
      await page.goto(base + '/de/admin/curation');
      await page.fill('#bo-pw', process.env.CHECKER_BACKOFFICE_PASSWORD ?? '');
      await page.click('button[type=submit]');
      await page.waitForURL('**/admin/curation', { timeout: 10_000 });
      await page.waitForTimeout(800);
      await page.getByRole('button', { name: /Bestätigen/ }).first().click();
      await page.waitForTimeout(800);
      await page.goto(base + '/de/broker/curators');
      await page.waitForTimeout(1200);
      await page.screenshot({ path: `${screenshotDir}/curators.png`, fullPage: true });
      if ((await page.locator('text=Bestätigt · +1 Punkt').count()) === 0) throw new Error('Bestätigte Meldung nicht im Kuratoren-Cockpit');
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
