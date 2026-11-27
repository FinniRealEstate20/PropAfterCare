'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { CheckIcon, FlagIcon } from './icons';

export const REASON_OPTIONS: { value: string; label: string }[] = [
  { value: 'link_broken', label: 'Link funktioniert nicht mehr' },
  { value: 'form_changed', label: 'Neue Formular-Version im Umlauf' },
  { value: 'wrong_info', label: 'Kosten / Fristen / Angaben falsch' },
  { value: 'office_moved', label: 'Behörde umgezogen / andere Zuständigkeit' },
  { value: 'other', label: 'Sonstiges' }
];

interface Props {
  formId: string;
  reportedBy: 'buyer' | 'broker';
  label: string;
  /** Bereits offene Prüfung → nur Hinweis anzeigen. */
  underReview?: boolean;
}

export function ReportOutdatedButton({ formId, reportedBy, label, underReview }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState(REASON_OPTIONS[0].value);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ id: string; duplicate: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/form-reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ formId, reason, note, reportedBy })
      });
      const json = (await res.json()) as {
        ok?: boolean;
        duplicate?: boolean;
        report?: { id: string };
        error?: string;
      };
      if (!res.ok || !json.report) {
        setError('Meldung konnte nicht gespeichert werden. Bitte später erneut versuchen.');
        return;
      }
      setResult({ id: json.report.id, duplicate: Boolean(json.duplicate) });
      router.refresh();
    } catch {
      setError('Keine Verbindung. Bitte später erneut versuchen.');
    } finally {
      setBusy(false);
    }
  }

  if (result) {
    return (
      <div className="mx-auto mt-6 flex max-w-md items-start gap-2 rounded-xl bg-emerald-50 px-4 py-3 text-left text-xs text-emerald-900 ring-1 ring-emerald-200">
        <CheckIcon className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" strokeWidth={3} />
        <span>
          {result.duplicate
            ? `Für dieses Formular läuft bereits eine Prüfung (${result.id}). Danke für den Hinweis!`
            : `Danke! Meldung ${result.id} ist eingegangen und wird binnen 48 Stunden geprüft. Das Formular bleibt bis dahin nutzbar.`}
        </span>
      </div>
    );
  }

  if (!open) {
    return (
      <p className="mt-6 text-center text-xs text-ink-muted">
        {underReview ? (
          <span>Für dieses Formular liegt bereits eine Meldung vor – Prüfung läuft.</span>
        ) : (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="inline-flex items-center gap-1 hover:text-ink-soft"
          >
            <FlagIcon className="h-3 w-3" />
            {label}
          </button>
        )}
      </p>
    );
  }

  return (
    <form
      onSubmit={submit}
      className="mx-auto mt-6 max-w-md rounded-xl border border-slate-200 bg-white p-4 text-left"
    >
      <div className="text-sm font-semibold text-ink">Was stimmt nicht?</div>
      <div className="mt-3 space-y-1.5">
        {REASON_OPTIONS.map(o => (
          <label key={o.value} className="flex cursor-pointer items-center gap-2 text-sm text-ink-soft">
            <input
              type="radio"
              name="reason"
              value={o.value}
              checked={reason === o.value}
              onChange={() => setReason(o.value)}
              className="accent-brand-600"
            />
            {o.label}
          </label>
        ))}
      </div>
      <textarea
        value={note}
        onChange={e => setNote(e.target.value)}
        maxLength={500}
        rows={3}
        placeholder="Optional: Was genau ist dir aufgefallen?"
        className="mt-3 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
      />
      {error && <p className="mt-2 text-xs text-red-700">{error}</p>}
      <div className="mt-3 flex justify-end gap-2">
        <button type="button" onClick={() => setOpen(false)} className="btn-secondary text-xs">
          Abbrechen
        </button>
        <button type="submit" disabled={busy} className="btn-primary text-xs disabled:opacity-60">
          {busy ? 'Sende…' : 'Melden'}
        </button>
      </div>
    </form>
  );
}
