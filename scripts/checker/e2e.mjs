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
