'use client';

import { useState } from 'react';

const ERRORS: Record<string, string> = {
  invalid_password: 'Passwort falsch.',
  too_many_attempts: 'Zu viele Fehlversuche. Bitte eine Minute warten.',
  not_configured: 'Backoffice ist nicht konfiguriert.'
};

export function BackofficeLoginForm({ target }: { target: string }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/backoffice/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password })
      });
      if (res.ok) {
        window.location.assign(target);
        return;
      }
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      setError(ERRORS[json.error ?? ''] ?? 'Anmeldung fehlgeschlagen.');
    } catch {
      setError('Keine Verbindung.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-4 space-y-3">
      <label className="block text-xs font-medium text-ink-soft" htmlFor="bo-pw">
        Passwort
      </label>
      <input
        id="bo-pw"
        type="password"
        autoComplete="current-password"
        value={password}
        onChange={e => setPassword(e.target.value)}
        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
        required
      />
      {error && <p className="text-xs text-red-700">{error}</p>}
      <button type="submit" disabled={busy} className="btn-primary w-full text-sm disabled:opacity-60">
        {busy ? 'Prüfe…' : 'Anmelden'}
      </button>
    </form>
  );
}
