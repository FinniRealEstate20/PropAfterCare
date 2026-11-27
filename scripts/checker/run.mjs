#!/usr/bin/env node
/**
 * Prüf-Bot: prüft PropAfterCare vollständig und schreibt einen Bericht.
 *
 *   npm run check                    alles (Lint, Typen, Unit, Build, API, Browser)
 *   npm run check -- --skip-build    vorhandenen Build verwenden
 *   CHECKER_DATABASE_URL=postgres://…/pac_test npm run check
 *                                    zusätzlich gegen Postgres (DB wird GELEERT!)
 *
 * Ausgabe: reports/checker/latest.json, latest.md, history.jsonl, screens/*.png
 * Exit-Code 1, wenn eine Prüfung fehlschlägt. Warnungen brechen nicht ab.
 */
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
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

// ── Postgres vorbereiten (nur explizite Test-DB) ───────────────────────────
async function resetPostgres(url) {
  const { default: postgres } = await import('postgres');
  const sql = postgres(url, { max: 1, onnotice: () => undefined });
  try {
    await sql.unsafe('drop schema if exists public cascade; create schema public; drop schema if exists auth cascade;');
    await sql.unsafe(readFileSync(path.join(ROOT, 'supabase/test/auth_stub.sql'), 'utf8'));
    for (const f of ['0001_init.sql', '0002_app_identifiers.sql']) {
      await sql.unsafe(readFileSync(path.join(ROOT, 'supabase/migrations', f), 'utf8'));
    }
    await sql.unsafe(readFileSync(path.join(ROOT, 'supabase/seed.sql'), 'utf8'));
  } finally {
    await sql.end();
  }
}

async function runtimeChecks(mode, port) {
  const t = Date.now();
  const dataFile = path.join(OUT, `store-${mode}-${Date.now()}.json`);
  const env = {
    ...SECRETS,
    PAC_INSECURE_COOKIES: '1',
    RESEND_API_KEY: '',
    ANTHROPIC_API_KEY: '',
    ...(mode === 'postgres'
      ? { DATABASE_URL: process.env.CHECKER_DATABASE_URL, PAC_DEMO_MODE: '' }
      : { DATABASE_URL: '', PAC_DATA_FILE: dataFile, PAC_DEMO_MODE: 'true' })
  };
  const logFile = path.join(OUT, `server-${mode}.log`);
  let server = await startServer({ port, env, logFile });

  const backdate = async (buyerId, milestoneId, days) => {
    await server.stop();
    const iso = new Date(Date.now() - days * 86_400_000).toISOString();
    if (mode === 'file') {
      const doc = JSON.parse(readFileSync(dataFile, 'utf8'));
      doc.milestones[buyerId][milestoneId].doneAt = iso;
      writeFileSync(dataFile, JSON.stringify(doc));
    } else {
      const { default: postgres } = await import('postgres');
      const sql = postgres(process.env.CHECKER_DATABASE_URL, { max: 1 });
      await sql`update buyer_milestones set done_at = ${iso}
                 where milestone_id = ${milestoneId}
                   and buyer_id = (select id from buyers where slug = ${buyerId})`;
      await sql.end();
    }
  };
  const restart = async () => {
    server = await startServer({ port, env, logFile });
    return server.base;
  };

  try {
    const { results } = await runApiChecks({ base: server.base, mode, restart, backdate });
    addChecks(`API-Prüfungen (${mode === 'file' ? 'Datei-Speicher' : 'Postgres'})`, results, Date.now() - t);

    if (mode === 'file' && !args.has('--skip-e2e')) {
      // Frischer Datenbestand für die Browser-Strecke
      await server.stop();
      writeFileSync(dataFile, '');
      const t2 = Date.now();
      server = await startServer({ port, env, logFile });
      process.env.CHECKER_BACKOFFICE_PASSWORD = SECRETS.BACKOFFICE_PASSWORD;
      const e2e = await runE2E({ base: server.base, screenshotDir: SCREENS });
      addChecks('Browser-Strecke (2 Geräte)', e2e, Date.now() - t2);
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

  if (!build.pass) {
    stages.push({ name: 'Laufzeit-Prüfungen', kind: 'checks', pass: false, ms: 0, checks: [{ name: 'Laufzeit-Prüfungen', pass: false, detail: 'übersprungen, Build fehlgeschlagen' }] });
  } else {
    try {
      await runtimeChecks('file', 3311);
    } catch (err) {
      addChecks('API-Prüfungen (Datei-Speicher)', [{ name: 'Server/Prüflauf', pass: false, detail: err.message }], 0);
    }
    if (process.env.CHECKER_DATABASE_URL) {
      try {
        await resetPostgres(process.env.CHECKER_DATABASE_URL);
        await runtimeChecks('postgres', 3312);
      } catch (err) {
        addChecks('API-Prüfungen (Postgres)', [{ name: 'Server/Prüflauf', pass: false, detail: err.message }], 0);
      }
    } else {
      warnings.push({ id: 'postgres-skipped', text: 'Postgres-Prüfung übersprungen (CHECKER_DATABASE_URL nicht gesetzt)', where: '-' });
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
