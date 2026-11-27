'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { REASON_OPTIONS } from './ReportOutdatedButton';
import { CheckIcon, ClockIcon, FlagIcon, XIcon } from './icons';

export interface FormReportDTO {
  id: string;
  formId: string;
  brokerId: string;
  reportedBy: 'broker' | 'buyer';
  reporterName: string;
  reason: string;
  note: string;
  status: 'under_review' | 'confirmed' | 'rejected';
  points: number;
  resolutionNote?: string;
  createdAt: string;
  resolvedAt?: string;
}

export const REPORT_STATUS_STYLE: Record<
  FormReportDTO['status'],
  { label: string; cls: string }
> = {
  under_review: { label: 'In Prüfung', cls: 'bg-amber-50 text-amber-800 ring-amber-200' },
  confirmed: { label: 'Bestätigt · +1 Punkt', cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
  rejected: { label: 'Zurückgewiesen', cls: 'bg-slate-100 text-ink-muted ring-slate-200' }
};

export function reasonLabel(value: string): string {
  return REASON_OPTIONS.find(o => o.value === value)?.label ?? value;
}

export function StatusIcon({ status }: { status: FormReportDTO['status'] }) {
  if (status === 'confirmed') return <CheckIcon className="h-3 w-3" strokeWidth={3} />;
  if (status === 'rejected') return <XIcon className="h-3 w-3" />;
  return <ClockIcon className="h-3 w-3" />;
}

export function CuratorReportsPanel({
  brokerId,
  formOptions
}: {
  brokerId: string;
  formOptions: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [reports, setReports] = useState<FormReportDTO[]>([]);
  const [formId, setFormId] = useState(formOptions[0]?.id ?? '');
  const [reason, setReason] = useState(REASON_OPTIONS[0].value);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const names = Object.fromEntries(formOptions.map(f => [f.id, f.name]));

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/form-reports?brokerId=${encodeURIComponent(brokerId)}`, {
        cache: 'no-store'
      });
      if (!res.ok) return;
      const json = (await res.json()) as { items: FormReportDTO[] };
      setReports(json.items);
    } catch {
      // ignore
    }
  }, [brokerId]);

  useEffect(() => {
    void load();
    const id = window.setInterval(load, 10_000);
    return () => window.clearInterval(id);
  }, [load]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!formId) return;
    setBusy(true);
    setFlash(null);
    try {
      const res = await fetch('/api/form-reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ formId, reason, note, reportedBy: 'broker' })
      });
      const json = (await res.json()) as { report?: FormReportDTO; duplicate?: boolean };
      if (res.ok && json.report) {
        setFlash(
          json.duplicate
            ? `Zu „${names[formId]}“ läuft bereits deine Meldung ${json.report.id}.`
            : `Meldung ${json.report.id} eingegangen – Prüfung binnen 48 Stunden.`
        );
        setNote('');
        await load();
        router.refresh();
      } else {
        setFlash('Meldung konnte nicht gespeichert werden.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-10 grid gap-6 lg:grid-cols-5">
      <form onSubmit={submit} className="card lg:col-span-2">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-ink">
          <FlagIcon className="h-4 w-4 text-brand-700" />
          Formular melden
        </h2>
        <p className="mt-1 text-xs text-ink-muted">
          Bestätigte Meldungen bringen 1 Punkt. Zurückgewiesene kosten nichts.
        </p>
        <label className="mt-4 block text-xs font-medium text-ink-soft" htmlFor="cur-form">
          Formular
        </label>
        <select
          id="cur-form"
          value={formId}
          onChange={e => setFormId(e.target.value)}
          className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
        >
          {formOptions.map(f => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
        <label className="mt-3 block text-xs font-medium text-ink-soft" htmlFor="cur-reason">
          Grund
        </label>
        <select
          id="cur-reason"
          value={reason}
          onChange={e => setReason(e.target.value)}
          className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
        >
          {REASON_OPTIONS.map(o => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <textarea
          value={note}
          onChange={e => setNote(e.target.value)}
          maxLength={500}
          rows={3}
          placeholder="Details, z. B. neuer Link oder neue Gebühr"
          className="mt-3 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
        />
        {flash && <p className="mt-2 text-xs text-ink-soft">{flash}</p>}
        <button type="submit" disabled={busy} className="btn-primary mt-3 w-full text-sm disabled:opacity-60">
          {busy ? 'Sende…' : 'Meldung abschicken'}
        </button>
      </form>

      <div className="lg:col-span-3">
        <h2 className="mb-3 text-lg font-semibold text-ink">Deine Meldungen</h2>
        {reports.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center text-sm text-ink-muted">
            Noch keine Meldungen in diesem Quartal. Hinweise deiner Käufer erscheinen ebenfalls hier.
          </div>
        ) : (
          <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200">
            {reports.map(r => {
              const st = REPORT_STATUS_STYLE[r.status];
              return (
                <li key={r.id} className="px-4 py-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-medium text-ink">{names[r.formId] ?? r.formId}</div>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ${st.cls}`}
                    >
                      <StatusIcon status={r.status} />
                      {st.label}
                    </span>
                  </div>
                  <div className="mt-0.5 text-xs text-ink-muted">
                    <span className="font-mono">{r.id}</span> · {reasonLabel(r.reason)} ·{' '}
                    {r.reportedBy === 'buyer' ? `Hinweis von ${r.reporterName}` : 'Von dir gemeldet'} ·{' '}
                    {new Date(r.createdAt).toLocaleDateString('de-DE')}
                  </div>
                  {r.note && <p className="mt-1 text-xs text-ink-soft">„{r.note}“</p>}
                  {r.resolutionNote && (
                    <p className="mt-1 text-xs text-ink-muted">Backoffice: {r.resolutionNote}</p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
