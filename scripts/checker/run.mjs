#!/usr/bin/env node
/**
 * Prüf-Bot: prüft PropAfterCare vollständig und schreibt einen Bericht.
 *
 *   npm run check                    alles (Lint, Typen, Unit, Build, API, Browser)
 *   npm run check -- --skip-build    vorhandenen Build verwenden
 *   CHECKER_DATABASE_URL=postgres://…/pac_test npm run check
 *                                    zusätzlich: Supabase-Migrationen auf frischem Postgres
 *                                    einspielen (Schemas public/auth/storage werden GELEERT!)
 *
 * Ausgabe: reports/checker/latest.json, latest.md, history.jsonl, screens/*.png
 * Exit-Code 1, wenn eine Prüfung fehlschlägt. Warnungen brechen nicht ab.
 */
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { existsSync as fileExists } from 'node:fs';
import { startServer } from './server.mjs';
import { runApiChecks, SECRETS } from './api-checks.mjs';
import { runE2E } from './e2e.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const OUT = path.join(ROOT, 'reports/checker');
const SCREENS = path.join(OUT, 'screens');
mkdirSync(SCREENS, { recursive: true });
const args = new Set(process.argv.slice(2));
const startedAt = new Date();
const stages = [];
const warnings = [];

const tail = (s, n = 40) => s.split('\n').filter(Boolean).slice(-n).join('\n');
function log(msg) {
  process.stdout.write(`[checker] ${msg}\n`);
}

function runCmd(name, cmd, cmdArgs, { env = {}, optional = false } = {}) {
  log(`▶ ${name}`);
  const t = Date.now();
  const r = spawnSync(cmd, cmdArgs, { cwd: ROOT, env: { ...process.env, ...env }, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const output = `${r.stdout ?? ''}\n${r.stderr ?? ''}`;
  const pass = r.status === 0;
  stages.push({ name, kind: 'command', pass, optional, ms: Date.now() - t, output: pass ? '' : tail(output) });
  log(`${pass ? '✔' : '✘'} ${name} (${Math.round((Date.now() - t) / 1000)} s)`);
  return { pass, output };
}

function addChecks(group, results, ms) {
  stages.push({ name: group, kind: 'checks', pass: results.every(r => r.pass), ms, checks: results });
  for (const r of results) log(`  ${r.pass ? '✔' : '✘'} ${r.name}${r.pass ? '' : ` – ${r.detail}`}`);
}

// ── Statische Hinweise (Warnungen, keine Fehler) ───────────────────────────
function staticAudits() {
  const read = p => (existsSync(path.join(ROOT, p)) ? readFileSync(path.join(ROOT, p), 'utf8') : '');
  const chat = read('src/app/api/chat/route.ts');
  const model = chat.match(/model:\s*'([^']+)'/)?.[1];
  if (model && /claude-(sonnet|opus|haiku)-[34]/.test(model)) {
    warnings.push({ id: 'outdated-model', text: `Chat nutzt Modell ${model} – aktuelle Claude-Generation prüfen`, where: 'src/app/api/chat/route.ts' });
  }
  if (/images\.unsplash\.com/.test(read('src/lib/mockData.ts'))) {
    warnings.push({ id: 'external-image', text: 'Makler-Foto wird extern (Unsplash) geladen – DSGVO/Offline-Risiko', where: 'src/lib/mockData.ts' });
  }
  const audit = spawnSync('npm', ['audit', '--omit=dev', '--json'], { cwd: ROOT, encoding: 'utf8' });
  try {
    const v = JSON.parse(audit.stdout).metadata?.vulnerabilities ?? {};
    if ((v.high ?? 0) + (v.critical ?? 0) > 0) {
      warnings.push({ id: 'npm-audit', text: `npm audit: ${v.critical ?? 0} kritisch, ${v.high ?? 0} hoch (Produktions-Abhängigkeiten)`, where: 'package.json' });
    }
  } catch {
    warnings.push({ id: 'npm-audit-unavailable', text: 'npm audit nicht ausführbar (kein Netz?)', where: '-' });
  }
}

// ── Schema-Prüfung: Supabase-Migrationen auf frischem Postgres ───────────
async function schemaCheck(url) {
  const t = Date.now();
  const { default: postgres } = await import('postgres');
  const sql = postgres(url, { max: 1, onnotice: () => undefined });
  const results = [];
  try {
    await sql.unsafe('drop schema if exists public cascade; drop schema if exists auth cascade; drop schema if exists storage cascade; create schema public;');
    await sql.unsafe(readFileSync(path.join(ROOT, 'supabase/test/supabase_stub.sql'), 'utf8'));
    const dir = path.join(ROOT, 'supabase/migrations');
    const files = (await import('node:fs')).readdirSync(dir).filter(f => f.endsWith('.sql')).sort();
    for (const f of files) {
      try {
        await sql.unsafe(readFileSync(path.join(dir, f), 'utf8'));
        results.push({ name: `Migration ${f}`, pass: true, detail: '' });
      } catch (err) {
        results.push({ name: `Migration ${f}`, pass: false, detail: err.message });
        break;
      }
    }
    const [{ n }] = await sql`select count(*)::int as n from pg_tables where schemaname = 'public' and rowsecurity = false`;
    results.push({ name: 'Alle öffentlichen Tabellen haben Row-Level-Security', pass: n === 0, detail: n ? `${n} Tabelle(n) ohne RLS` : '' });
  } finally {
    await sql.end();
  }
  addChecks('Datenbank-Schema (Supabase-Migrationen)', results, Date.now() - t);
}

// ── Laufzeit-Prüfungen im Demo-Modus (ohne Supabase) ───────────────────────
async function runtimeChecks(port) {
  const t = Date.now();
  const env = {
    ...SECRETS,
    NEXT_PUBLIC_SUPABASE_URL: '',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: '',
    SUPABASE_SERVICE_ROLE_KEY: '',
    STRIPE_SECRET_KEY: '',
    RESEND_API_KEY: '',
    ANTHROPIC_API_KEY: '',
    PAC_DATA_FILE: path.join(OUT, `store-${Date.now()}.json`),
    PAC_DEMO_MODE: 'true',
    PAC_INSECURE_COOKIES: '1'
  };
  const logFile = path.join(OUT, 'server.log');
  const server = await startServer({ port, env, logFile });
  try {
    // Optionale Funktions-Prüfungen (z. B. Bewertungs-Trigger, Mitkuration)
    const extraPath = path.join(ROOT, 'scripts/checker/feature-checks.mjs');
    const extras = fileExists(extraPath) ? (await import(extraPath)).featureChecks : [];
    const { results } = await runApiChecks({ base: server.base, env }, extras);
    addChecks('API- und Seiten-Prüfungen (Demo-Modus)', results, Date.now() - t);
    if (!args.has('--skip-e2e')) {
      const t2 = Date.now();
      process.env.CHECKER_BACKOFFICE_PASSWORD = SECRETS.BACKOFFICE_PASSWORD;
      const e2e = await runE2E({ base: server.base, screenshotDir: SCREENS });
      addChecks('Browser-Strecke', e2e, Date.now() - t2);
    }
  } finally {
    await server.stop();
  }
}

// ── Bericht ────────────────────────────────────────────────────────────────
function writeReport() {
  const failed = stages.filter(s => !s.pass && !s.optional);
  const checks = stages.flatMap(s => s.checks ?? [{ name: s.name, pass: s.pass }]);
  const summary = {
    ok: failed.length === 0,
    startedAt: startedAt.toISOString(),
    durationSec: Math.round((Date.now() - startedAt.getTime()) / 1000),
    commit: spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).stdout.trim(),
    branch: spawnSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).stdout.trim(),
    passed: checks.filter(c => c.pass).length,
    failed: checks.filter(c => !c.pass).length,
    warnings: warnings.length
  };
  const report = { summary, stages, warnings };
  writeFileSync(path.join(OUT, 'latest.json'), JSON.stringify(report, null, 2));
  appendFileSync(path.join(OUT, 'history.jsonl'), JSON.stringify(summary) + '\n');

  const md = [];
  md.push(`# Prüf-Bot-Bericht – ${summary.ok ? 'BESTANDEN' : 'FEHLGESCHLAGEN'}`, '');
  md.push(`- **Zeit:** ${summary.startedAt} (${summary.durationSec} s)`);
  md.push(`- **Stand:** \`${summary.branch}\` @ \`${summary.commit}\``);
  md.push(`- **Ergebnis:** ${summary.passed} bestanden · ${summary.failed} fehlgeschlagen · ${summary.warnings} Warnungen`, '');
  md.push('| Stufe | Ergebnis | Dauer |', '|---|---|---|');
  for (const s of stages) md.push(`| ${s.name} | ${s.pass ? 'OK' : s.optional ? 'übersprungen/optional' : '**FEHLER**'} | ${Math.round(s.ms / 1000)} s |`);
  for (const s of stages.filter(x => x.checks)) {
    md.push('', `## ${s.name}`, '', '| Prüfung | Ergebnis | Detail |', '|---|---|---|');
    for (const c of s.checks) md.push(`| ${c.name} | ${c.pass ? 'OK' : '**FEHLER**'} | ${(c.detail || '').replace(/\|/g, '\\|').slice(0, 160)} |`);
  }
  const fails = stages.filter(s => !s.pass && s.output);
  if (fails.length) {
    md.push('', '## Fehlerausgaben');
    for (const s of fails) md.push('', `### ${s.name}`, '', '```', s.output, '```');
  }
  if (warnings.length) {
    md.push('', '## Warnungen (kein Abbruch)', '');
    for (const w of warnings) md.push(`- **${w.id}** – ${w.text} (\`${w.where}\`)`);
  }
  writeFileSync(path.join(OUT, 'latest.md'), md.join('\n') + '\n');
  return summary;
}

// ── Ablauf ─────────────────────────────────────────────────────────────────
async function main() {
  runCmd('Lint', 'npm', ['run', 'lint', '--silent']);
  runCmd('Typprüfung', 'npm', ['run', 'typecheck', '--silent']);
  runCmd('Unit-Tests', 'npx', ['vitest', 'run']);
  const build = args.has('--skip-build') && existsSync(path.join(ROOT, '.next/BUILD_ID'))
    ? { pass: true }
    : runCmd('Produktions-Build', 'npm', ['run', 'build', '--silent']);
  staticAudits();

  if (process.env.CHECKER_DATABASE_URL) {
    try {
      await schemaCheck(process.env.CHECKER_DATABASE_URL);
    } catch (err) {
      addChecks('Datenbank-Schema (Supabase-Migrationen)', [{ name: 'Schema-Prüfung', pass: false, detail: err.message }], 0);
    }
  } else {
    warnings.push({ id: 'schema-skipped', text: 'Schema-Prüfung übersprungen (CHECKER_DATABASE_URL nicht gesetzt)', where: '-' });
  }

  if (!build.pass) {
    stages.push({ name: 'Laufzeit-Prüfungen', kind: 'checks', pass: false, ms: 0, checks: [{ name: 'Laufzeit-Prüfungen', pass: false, detail: 'übersprungen, Build fehlgeschlagen' }] });
  } else {
    try {
      await runtimeChecks(3311);
    } catch (err) {
      addChecks('API- und Seiten-Prüfungen (Demo-Modus)', [{ name: 'Server/Prüflauf', pass: false, detail: err.message }], 0);
    }
  }

  const summary = writeReport();
  log(`${summary.ok ? 'BESTANDEN' : 'FEHLGESCHLAGEN'}: ${summary.passed} ok, ${summary.failed} Fehler, ${summary.warnings} Warnungen → reports/checker/latest.md`);
  process.exit(summary.ok ? 0 : 1);
}

main().catch(err => {
  console.error(err);
  process.exit(2);
});
