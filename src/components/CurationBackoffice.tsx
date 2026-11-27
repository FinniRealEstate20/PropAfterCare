'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  REPORT_STATUS_STYLE,
  StatusIcon,
  reasonLabel,
  type FormReportDTO
} from './CuratorReportsPanel';

const SLA_HOURS = 48;

function slaLabel(createdAt: string): { text: string; overdue: boolean } {
  const due = new Date(createdAt).getTime() + SLA_HOURS * 3600_000;
  const hours = Math.round((due - Date.now()) / 3600_000);
  if (hours < 0) return { text: `${-hours} Std überfällig`, overdue: true };
  return { text: `noch ${hours} Std`, overdue: false };
}

export function BackofficeLogout() {
  return (
    <button
      type="button"
      onClick={async () => {
        await fetch('/api/backoffice/session', { method: 'DELETE' }).catch(() => null);
        window.location.reload();
      }}
      className="text-sm font-medium text-ink-soft hover:text-ink"
    >
      Abmelden
    </button>
  );
}

export function CurationBackoffice({ formNames }: { formNames: Record<string, string> }) {
  const [reports, setReports] = useState<FormReportDTO[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/form-reports?scope=backoffice', { cache: 'no-store' });
      if (!res.ok) return;
      const json = (await res.json()) as { items: FormReportDTO[] };
      setReports(json.items);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void load();
    const id = window.setInterval(load, 10_000);
    return () => window.clearInterval(id);
  }, [load]);

  async function decide(id: string, decision: 'confirmed' | 'rejected') {
    setBusy(id);
    try {
      const res = await fetch('/api/form-reports', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, decision, note: notes[id] })
      });
      if (res.status === 401) {
        // Sitzung abgelaufen → zurück zum Login
        window.location.assign(`${window.location.pathname.replace(/\/admin.*/, '')}/admin/login`);
        return;
      }
      await load();
    } finally {
      setBusy(null);
    }
  }

  const open = reports.filter(r => r.status === 'under_review');
  const done = reports.filter(r => r.status !== 'under_review');

  return (
    <>
      <section className="mt-8">
        <h2 className="mb-3 text-lg font-semibold text-ink">Offene Meldungen ({open.length})</h2>
        {open.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center text-sm text-ink-muted">
            Keine offenen Meldungen.
          </div>
        ) : (
          <div className="space-y-3">
            {open.map(r => {
              const sla = slaLabel(r.createdAt);
              return (
                <article key={r.id} className="card">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="font-semibold text-ink">{formNames[r.formId] ?? r.formId}</div>
                      <div className="mt-0.5 text-xs text-ink-muted">
                        <span className="font-mono">{r.id}</span> · {reasonLabel(r.reason)} ·{' '}
                        {r.reporterName} · {r.orgName ?? ''}{r.demo ? ' · Demo' : ''} · {new Date(r.createdAt).toLocaleString('de-DE')}
                      </div>
                    </div>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        sla.overdue ? 'bg-red-50 text-red-700' : 'bg-slate-100 text-ink-soft'
                      }`}
                    >
                      SLA {sla.text}
                    </span>
                  </div>
                  {r.note && <p className="mt-2 text-sm text-ink-soft">„{r.note}“</p>}
                  <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                    <input
                      value={notes[r.id] ?? ''}
                      onChange={e => setNotes(n => ({ ...n, [r.id]: e.target.value }))}
                      placeholder="Notiz zur Entscheidung (optional)"
                      maxLength={500}
                      className="flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={busy === r.id}
                        onClick={() => decide(r.id, 'rejected')}
                        className="btn-secondary text-xs disabled:opacity-60"
                      >
                        Zurückweisen
                      </button>
                      <button
                        type="button"
                        disabled={busy === r.id}
                        onClick={() => decide(r.id, 'confirmed')}
                        className="btn-primary text-xs disabled:opacity-60"
                      >
                        Bestätigen · +1 Punkt
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <section className="mt-10">
        <h2 className="mb-3 text-lg font-semibold text-ink">Entschieden ({done.length})</h2>
        {done.length > 0 && (
          <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200">
            {done.map(r => {
              const st = REPORT_STATUS_STYLE[r.status];
              return (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                  <div>
                    <div className="font-medium text-ink">{formNames[r.formId] ?? r.formId}</div>
                    <div className="text-xs text-ink-muted">
                      <span className="font-mono">{r.id}</span> · {r.reporterName}
                      {r.resolutionNote ? ` · ${r.resolutionNote}` : ''}
                    </div>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ${st.cls}`}
                  >
                    <StatusIcon status={r.status} />
                    {st.label}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}
