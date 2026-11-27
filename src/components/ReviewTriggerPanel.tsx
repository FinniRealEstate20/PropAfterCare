'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

import { hasUsedChat } from '@/lib/chatUsageStore';
import { DEMO_CLOCK_EVENT, advanceDays, demoNow, getOffsetDays, resetClock } from '@/lib/demoClock';
import { loadDoneAt, loadStatuses } from '@/lib/milestoneStore';
import { MOVE_IN_MILESTONE, evaluateReviewTrigger, type TriggerEvaluation } from '@/lib/reputation/trigger';
import type { Buyer, MilestoneStatus } from '@/types';

import { AlertTriangleIcon, CheckIcon, ClockIcon, MailIcon, XIcon } from './icons';

interface SentRequest {
  id: string;
  buyerId: string;
  to: string;
  delivery: 'sent' | 'preview' | 'failed';
  source: 'cockpit' | 'cron';
  createdAt: string;
}

interface Row {
  buyerId: string;
  name: string;
  evaluation: TriggerEvaluation;
  request?: SentRequest;
  /** Nur Demo: Stand aus dem Browser, der beim Versand mitgeschickt wird. */
  demoState?: { milestones: { id: string; status: MilestoneStatus }[]; movedInAt: string | null; aiChatUsed: boolean };
}

interface EmailPreview {
  to: string;
  subject: string;
  html: string;
}

type ApiState =
  | { mode: 'real'; mailer: 'resend' | 'preview'; buyers: Omit<Row, 'demoState'>[] }
  | { mode: 'demo'; mailer: 'preview'; demoMode: boolean; items: SentRequest[] };

/** Demo: Stand der Beispiel-Käufer aus diesem Browser (localStorage). */
function demoRows(buyers: readonly Buyer[], sent: SentRequest[], now: Date): Row[] {
  return buyers.map(b => {
    const overrides = loadStatuses(b.id);
    const milestones = b.milestones.map(m => ({ id: m.id, status: overrides[m.id] ?? m.status }));
    const movedInAt = milestones.find(m => m.id === MOVE_IN_MILESTONE)?.status === 'done'
      ? loadDoneAt(b.id)[MOVE_IN_MILESTONE] ?? null
      : null;
    const aiChatUsed = b.aiChatUsed || hasUsedChat(b.id);
    return {
      buyerId: b.id,
      name: b.name,
      evaluation: evaluateReviewTrigger({ milestones, movedInAt, aiChatUsed, now }),
      request: sent.find(r => r.buyerId === b.id && r.delivery !== 'failed'),
      demoState: { milestones, movedInAt, aiChatUsed }
    };
  });
}

/**
 * Bewertungs-Trigger je Käufer. Eingeloggte Makler sehen ihre echten Käufer
 * (Stand vom Server, Versand per täglichem Cron oder hier sofort); Besucher
 * sehen die Demo mit Beispiel-Käufern und Zeitreise.
 */
export function ReviewTriggerPanel({ demoBuyers }: { demoBuyers: readonly Buyer[] }) {
  const router = useRouter();
  const [api, setApi] = useState<ApiState | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [offset, setOffset] = useState(0);
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<EmailPreview | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/review-requests', { cache: 'no-store' });
      if (res.ok) setApi((await res.json()) as ApiState);
    } catch {
      // offline
    }
  }, []);

  useEffect(() => {
    if (!api) return;
    if (api.mode === 'real') setRows(api.buyers);
    else setRows(demoRows(demoBuyers, api.items, demoNow()));
  }, [api, demoBuyers, offset, tick]);

  useEffect(() => {
    void load();
    const refreshClock = () => setOffset(getOffsetDays());
    refreshClock();
    const onStorage = (e: StorageEvent) => {
      if (e.key?.startsWith('pac:')) setTick(t => t + 1);
    };
    window.addEventListener(DEMO_CLOCK_EVENT, refreshClock);
    window.addEventListener('storage', onStorage);
    const id = window.setInterval(load, 10_000);
    return () => {
      window.removeEventListener(DEMO_CLOCK_EVENT, refreshClock);
      window.removeEventListener('storage', onStorage);
      window.clearInterval(id);
    };
  }, [load]);

  useEffect(() => {
    if (!preview) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setPreview(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [preview]);

  const isDemo = api?.mode === 'demo';
  const clockEnabled = api?.mode === 'demo' && api.demoMode;

  async function send(row: Row) {
    setBusy(row.buyerId);
    setError(null);
    try {
      const res = await fetch('/api/review-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          isDemo
            ? { buyerId: row.buyerId, ...row.demoState, simulatedNow: clockEnabled ? demoNow().toISOString() : undefined }
            : { buyerId: row.buyerId }
        )
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string; detail?: string };
      if (!res.ok) {
        setError(
          json.error === 'not_eligible'
            ? 'Der Server hat die Bedingungen erneut geprüft – noch nicht alle erfüllt.'
            : json.error === 'no_review_url'
              ? 'In deinem Makler-Profil fehlt der Google-Bewertungslink.'
              : `Versand fehlgeschlagen${json.detail ? `: ${json.detail}` : ''}.`
        );
      }
      await load();
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  async function openPreview(buyerId: string) {
    const res = await fetch(`/api/review-requests?preview=${encodeURIComponent(buyerId)}`, { cache: 'no-store' });
    if (res.ok) setPreview(((await res.json()) as { email: EmailPreview }).email);
  }

  const shownDate = (clockEnabled ? demoNow() : new Date()).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });

  return (
    <section className="mt-10">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-ink">Bewertungs-Trigger je Käufer</h2>
          <p className="text-xs text-ink-muted">
            {isDemo
              ? 'Demo mit Beispiel-Käufern: berechnet aus diesem Browser. Es werden keine echten E-Mails verschickt.'
              : 'Ein täglicher Lauf verschickt die Anfrage automatisch, sobald alle drei Bedingungen erfüllt sind – hier lässt sie sich auch sofort auslösen.'}
          </p>
        </div>
        {clockEnabled && (
          <div className="flex items-center gap-2 rounded-full bg-white px-3 py-1.5 text-xs ring-1 ring-slate-200">
            <ClockIcon className="h-3.5 w-3.5 text-ink-muted" />
            <span className="text-ink-soft">
              Demo-Datum <span className="font-semibold text-ink">{shownDate}</span>
              {offset > 0 && <span className="text-amber-700"> (+{offset} T)</span>}
            </span>
            <button type="button" onClick={() => advanceDays(7)} className="rounded-full bg-brand-50 px-2 py-0.5 font-semibold text-brand-700 hover:bg-brand-100">
              +7 Tage
            </button>
            {offset > 0 && (
              <button type="button" onClick={resetClock} className="rounded-full bg-slate-100 px-2 py-0.5 font-medium text-ink-soft hover:bg-slate-200">
                Heute
              </button>
            )}
          </div>
        )}
      </div>

      {api?.mode === 'real' && api.mailer === 'preview' && (
        <div className="mb-4 flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900 ring-1 ring-amber-200">
          <AlertTriangleIcon className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
          <span>E-Mail-Versand ist nicht konfiguriert (RESEND_API_KEY). Anfragen werden nur protokolliert.</span>
        </div>
      )}
      {error && <div className="mb-4 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-800 ring-1 ring-red-200">{error}</div>}
      {api?.mode === 'real' && rows.length === 0 && (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center text-sm text-ink-muted">
          Noch keine Käufer. Lade Käufer über „Einladungen“ ein.
        </div>
      )}

      <div className="space-y-3">
        {rows.map(row => {
          const { evaluation, request } = row;
          const badge = request
            ? request.delivery === 'sent'
              ? { label: 'Anfrage zugestellt', cls: 'bg-emerald-50 text-emerald-700' }
              : { label: 'Anfrage protokolliert', cls: 'bg-sky-50 text-sky-700' }
            : evaluation.eligible
              ? { label: 'Bereit zum Versand', cls: 'bg-emerald-100 text-emerald-800' }
              : { label: 'Wartet', cls: 'bg-slate-100 text-ink-muted' };
          return (
            <article key={row.buyerId} className="card">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-semibold text-ink">{row.name}</h3>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${badge.cls}`}>{badge.label}</span>
                  </div>
                  <ul className="mt-3 flex flex-wrap gap-2">
                    {evaluation.conditions.map(c => (
                      <li
                        key={c.key}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs ring-1 ${
                          c.met ? 'bg-emerald-50 text-emerald-800 ring-emerald-200' : 'bg-white text-ink-soft ring-slate-200'
                        }`}
                      >
                        {c.met ? <CheckIcon className="h-3.5 w-3.5" strokeWidth={3} /> : <ClockIcon className="h-3.5 w-3.5 text-ink-muted" />}
                        <span className="font-medium">{c.label}</span>
                        <span className="text-ink-muted">· {c.detail}</span>
                      </li>
                    ))}
                  </ul>
                  {request && (
                    <p className="mt-2 text-xs text-ink-muted">
                      {request.id} · {request.source === 'cron' ? 'automatisch' : 'manuell'} · an {request.to} ·{' '}
                      {new Date(request.createdAt).toLocaleString('de-DE')}
                    </p>
                  )}
                </div>
                <div className="flex flex-shrink-0 gap-2">
                  {isDemo && (
                    <button type="button" onClick={() => openPreview(row.buyerId)} className="btn-secondary text-xs">
                      Mail-Vorschau
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={!evaluation.eligible || Boolean(request) || busy === row.buyerId}
                    onClick={() => send(row)}
                    className="btn-primary inline-flex items-center gap-1.5 text-xs disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <MailIcon className="h-3.5 w-3.5" />
                    {busy === row.buyerId ? 'Sende…' : request ? 'Gesendet' : 'Anfrage senden'}
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {isDemo && (
        <p className="mt-3 text-xs text-ink-muted">
          Tipp für die Demo: Im Käufer-Dashboard „Übergabeprotokoll vorbereiten“ und mindestens fünf Meilensteine
          abhaken, einmal den KI-Chat nutzen, dann hier „+7 Tage“ klicken.
        </p>
      )}

      {preview && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Vorschau der Bewertungs-Mail"
          onClick={() => setPreview(null)}
        >
          <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl" onClick={e => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
              <div className="min-w-0 text-sm">
                <div className="text-xs text-ink-muted">An: {preview.to}</div>
                <div className="truncate font-semibold text-ink">{preview.subject}</div>
              </div>
              <button type="button" onClick={() => setPreview(null)} className="rounded-full p-1 text-ink-muted hover:bg-slate-100" aria-label="Schließen">
                <XIcon className="h-4 w-4" />
              </button>
            </div>
            <iframe title="Mail-Vorschau" sandbox="" srcDoc={preview.html} className="h-[60vh] w-full border-0" />
          </div>
        </div>
      )}
    </section>
  );
}
