// Startet/stoppt einen Next.js-Produktionsserver als eigene Prozessgruppe
// (damit beim Beenden auch der Kindprozess "next-server" sicher stirbt).
import { spawn } from 'node:child_process';
import { openSync } from 'node:fs';

export async function startServer({ port, env, logFile }) {
  const out = openSync(logFile, 'a');
  const child = spawn('npx', ['next', 'start', '-p', String(port)], {
    env: { ...process.env, ...env, PORT: String(port) },
    stdio: ['ignore', out, out],
    detached: true
  });
  const base = `http://localhost:${port}`;
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Server beendet (Code ${child.exitCode}), siehe ${logFile}`);
    try {
      const res = await fetch(`${base}/de`, { redirect: 'manual' });
      if (res.status < 500) return { base, stop: () => stopServer(child) };
    } catch {
      // noch nicht bereit
    }
    await new Promise(r => setTimeout(r, 500));
  }
  stopServer(child);
  throw new Error(`Server auf Port ${port} nicht bereit nach 60 s`);
}

async function stopServer(child) {
  try {
    process.kill(-child.pid, 'SIGTERM');
  } catch {
    // bereits beendet
  }
  await new Promise(r => setTimeout(r, 800));
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {
    // ok
  }
}
