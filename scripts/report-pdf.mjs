#!/usr/bin/env node
/**
 * Markdown → PDF im PropAfterCare-Design (A4, Seitenzahlen).
 *   npm run report:pdf -- <eingabe.md> <ausgabe.pdf> [--title "Titel"]
 * Nutzt marked (Markdown) und Playwright/Chromium (Druck).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { marked } from 'marked';
import { chromium } from 'playwright';

const [input, output, ...rest] = process.argv.slice(2);
if (!input || !output) {
  console.error('Aufruf: npm run report:pdf -- <eingabe.md> <ausgabe.pdf> [--title "Titel"]');
  process.exit(1);
}
const titleIdx = rest.indexOf('--title');
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

const md = readFileSync(input, 'utf8');
const title = titleIdx >= 0 ? rest[titleIdx + 1] : (md.match(/^#\s+(.+)$/m)?.[1] ?? 'PropAfterCare');

// Emoji-Ampeln als farbige Punkte (Druck-Schriften haben oft keine Emoji-Glyphen).
const DOTS = { '🟢': 'green', '🟡': 'amber', '🔴': 'red' };
let body = marked.parse(md, { gfm: true });
for (const [emoji, cls] of Object.entries(DOTS)) {
  body = body.split(emoji).join(`<span class="dot ${cls}"></span>`);
}
// Relative Markdown-Links auf andere Dokumente sind im PDF tot → als Text belassen.
body = body.replace(/<a href="(?!https?:)[^"]*">([^<]*)<\/a>/g, '<span class="ref">$1</span>');

let logo = '';
try {
  logo = `data:image/svg+xml;base64,${readFileSync(path.join(ROOT, 'public/logo.svg')).toString('base64')}`;
} catch {
  // ohne Logo
}

const html = `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>${title}</title>
<style>
  @page { size: A4; margin: 22mm 18mm 20mm 18mm; }
  :root { --brand: #0469c4; --ink: #0f172a; --soft: #334155; --muted: #64748b; --line: #e2e8f0; }
  * { box-sizing: border-box; }
  body { font-family: "Inter", "Helvetica Neue", Arial, sans-serif; color: var(--ink); font-size: 10.5pt; line-height: 1.5; margin: 0; }
  .cover { display: flex; align-items: center; justify-content: space-between; border-bottom: 3px solid var(--brand); padding-bottom: 10px; margin-bottom: 18px; }
  .cover img { height: 34px; }
  .cover .meta { font-size: 8.5pt; color: var(--muted); text-align: right; }
  h1 { font-size: 21pt; line-height: 1.2; margin: 0 0 10px; color: var(--ink); }
  h2 { font-size: 14pt; color: var(--brand); margin: 22px 0 8px; padding-bottom: 4px; border-bottom: 1px solid var(--line); break-after: avoid; }
  h3 { font-size: 11.5pt; margin: 16px 0 6px; break-after: avoid; }
  p, li { color: var(--soft); }
  strong { color: var(--ink); }
  blockquote { margin: 10px 0; padding: 8px 12px; border-left: 3px solid var(--brand); background: #f1f7fd; color: var(--soft); border-radius: 0 6px 6px 0; }
  blockquote p { margin: 2px 0; }
  table { width: 100%; border-collapse: collapse; margin: 8px 0 12px; font-size: 9pt; break-inside: auto; }
  tr { break-inside: avoid; }
  th { background: #f1f5f9; text-align: left; font-weight: 600; color: var(--ink); }
  th, td { border: 1px solid var(--line); padding: 5px 7px; vertical-align: top; }
  code { font-family: "SFMono-Regular", Menlo, Consolas, monospace; font-size: 8.5pt; background: #f1f5f9; padding: 1px 4px; border-radius: 4px; }
  pre { background: #0f172a; color: #e2e8f0; padding: 10px 12px; border-radius: 8px; font-size: 8pt; white-space: pre-wrap; word-break: break-word; }
  pre code { background: none; color: inherit; padding: 0; }
  hr { border: none; border-top: 1px solid var(--line); margin: 18px 0; }
  .dot { display: inline-block; width: 10px; height: 10px; border-radius: 50%; vertical-align: -1px; }
  .dot.green { background: #16a34a; } .dot.amber { background: #f59e0b; } .dot.red { background: #dc2626; }
  .ref { color: var(--brand); }
  a { color: var(--brand); text-decoration: none; }
</style></head><body>
<div class="cover">${logo ? `<img src="${logo}" alt="PropAfterCare">` : '<strong>PropAfterCare</strong>'}
<div class="meta">Erstellt am ${new Date().toLocaleDateString('de-DE', { day: '2-digit', month: 'long', year: 'numeric' })}<br>Vertraulich</div></div>
${body}
</body></html>`;

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.setContent(html, { waitUntil: 'load' });
  await page.pdf({
    path: output,
    format: 'A4',
    printBackground: true,
    displayHeaderFooter: true,
    headerTemplate: '<div></div>',
    footerTemplate: `<div style="width:100%;font-size:7.5pt;color:#94a3b8;padding:0 18mm;display:flex;justify-content:space-between;font-family:Arial,sans-serif">
      <span>${title.replace(/[<>&]/g, '').replace(/^PropAfterCare\s*[–-]\s*/, 'PropAfterCare – ')}</span><span>Seite <span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`,
    margin: { top: '22mm', bottom: '20mm', left: '18mm', right: '18mm' }
  });
  console.log(`PDF geschrieben: ${output}`);
} finally {
  await browser.close();
}
