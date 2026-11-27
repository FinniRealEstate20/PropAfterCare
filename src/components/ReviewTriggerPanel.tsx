'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  DEMO_CLOCK_EVENT,
  advanceDays,
  demoNow,
  getOffsetDays,
  resetClock
} from '@/lib/demoClock';
import { evaluateReviewTrigger, type TriggerEvaluation } from '@/lib/reputation/trigger';
import { buildTriggerState, type StoredMilestoneState } from '@/lib/reputation/state';
import type { Buyer } from '@/types';
import { AlertTriangleIcon, CheckIcon, ClockIcon, MailIcon, XIcon } from './icons';

interface SentRequest {
  id: string;
  buyerId: string;
  to: string;
  subject: string;
  delivery: 'sent' | 'preview' | 'failed';
  source: 'cockpit' | 'cron';
  error?: string;
  createdAt: string;
}

interface BuyerState {
  buyer: Buyer;
  evaluation: TriggerEvaluation;
}

interface ServerState {
  states: Record<string, Record<string, StoredMilestoneState>>;
  chatUsage: Record<string, string>;
}

interface EmailPreview {
  to: string;
  subject: string;
  html: string;
}

// Anzeige-Vorschau mit derselben Logik wie der Server (Quelle: Server-Stand).
function computeStates(buyers: readonly Buyer[], server: ServerState, now: Date): BuyerState[] {
  return buyers.map(buyer => {
    const state = buildTriggerState(buyer, server.states[buyer.id] ?? {}, server.chatUsage[buyer.id]);
    return { buyer, evaluation: evaluateReviewTrigger({ ...state, now }) };
  });
}

export function ReviewTriggerPanel({ buyers }: { buyers: readonly Buyer[] }) {
  const router = useRouter();
  const [states, setStates] = useState<BuyerState[]>([]);
  const [sent, setSent] = useState<Record<string, SentRequest>>({});
  const [mailer, setMailer] = useState<'resend' | 'preview'>('preview');
  const [demoMode, setDemoMode] = useState(true);
  const [server, setServer] = useState<ServerState>({ states: {}, chatUsage: {} });
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<EmailPreview | null>(null);

  const loadServer = useCallback(async () => {
    try {
      const res = await fetch('/api/milestones', { cache: 'no-store' });
      if (res.ok) setServer((await res.json()) as ServerState);
    } catch {
      // ignore
    }
  }, []);

  const refresh = useCallback(() => {
    setOffset(demoMode ? getOffsetDays() : 0);
  }, [demoMode]);

  useEffect(() => {
    setStates(computeStates(buyers, server, demoMode ? demoNow() : new Date()));
  }, [buyers, server, offset, demoMode]);

  const loadSent = useCallback(async () => {
    try {
      const res = await fetch('/api/review-requests', { cache: 'no-store' });
      if (!res.ok) return;
      const json = (await res.json()) as {
        items: SentRequest[];
        mailer: 'resend' | 'preview';
        demoMode: boolean;
      };
      setDemoMode(json.demoMode);
      const map: Record<string, SentRequest> = {};
      // Liste ist neueste zuerst → erster Treffer pro Käufer gewinnt.
      for (const item of json.items) {
        if (!map[item.buyerId] && item.delivery !== 'failed') map[item.buyerId] = item;
      }
      setSent(map);
      setMailer(json.mailer);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    refresh();
    void loadSent();
    void loadServer();
    window.addEventListener(DEMO_CLOCK_EVENT, refresh);
    const id = window.setInterval(() => {
      void loadServer();
      void loadSent();
    }, 5_000);
    return () => {
      window.removeEventListener(DEMO_CLOCK_EVENT, refresh);
      window.clearInterval(id);
    };
  }, [refresh, loadSent, loadServer]);

  useEffect(() => {
    if (!preview) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setPreview(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [preview]);

  async function send(state: BuyerState) {
    setBusy(state.buyer.id);
    setError(null);
    try {
      const res = await fetch('/api/review-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          buyerId: state.buyer.id,
          simulatedNow: demoMode ? demoNow().toISOString() : undefined
        })
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string; detail?: string };
      if (!res.ok) {
        setError(
          json.error === 'not_eligible'
            ? 'Der Server hat die Bedingungen erneut geprüft – noch nicht alle erfüllt.'
            : `Versand fehlgeschlagen${json.detail ? `: ${json.detail}` : ''}.`
        );
      }
      await loadSent();
      router.refresh(); // Kennzahlen (Anfragen gesendet, Conversion) neu rendern
    } finally {
      setBusy(null);
    }
  }

  async function openPreview(buyerId: string) {
    const res = await fetch(`/api/review-requests?preview=${encodeURIComponent(buyerId)}`, {
      cache: 'no-store'
    });
    if (!res.ok) return;
    const json = (await res.json()) as { email: EmailPreview };
    setPreview(json.email);
  }

  const simulatedDate = (demoMode ? demoNow() : new Date()).toLocaleDateString('de-DE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  });

  return (
    <section className="mt-10">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-ink">Bewertungs-Trigger je Käufer</h2>
          <p className="text-xs text-ink-muted">
            Live aus dem Server-Stand der Käufer-Dashboards berechnet. Ein täglicher Cron-Job
            verschickt die Anfrage automatisch, sobald alle drei Bedingungen erfüllt sind – hier
            lässt sie sich auch sofort auslösen.
          </p>
        </div>
        {demoMode && (
          <div className="flex items-center gap-2 rounded-full bg-white px-3 py-1.5 text-xs ring-1 ring-slate-200">
            <ClockIcon className="h-3.5 w-3.5 text-ink-muted" />
            <span className="text-ink-soft">
              Demo-Datum <span className="font-semibold text-ink">{simulatedDate}</span>
              {offset > 0 && <span className="text-amber-700"> (+{offset} T)</span>}
            </span>
            <button
              type="button"
              onClick={() => advanceDays(7)}
              className="rounded-full bg-brand-50 px-2 py-0.5 font-semibold text-brand-700 hover:bg-brand-100"
            >
              +7 Tage
            </button>
            {offset > 0 && (
              <button
                type="button"
                onClick={resetClock}
                className="rounded-full bg-slate-100 px-2 py-0.5 font-medium text-ink-soft hover:bg-slate-200"
              >
                Heute
              </button>
            )}
          </div>
        )}
      </div>

      {mailer === 'preview' && (
        <div className="mb-4 flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900 ring-1 ring-amber-200">
          <AlertTriangleIcon className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
          <span>
            Vorschau-Modus: Kein Mail-Provider konfiguriert (RESEND_API_KEY / MAIL_FROM). Anfragen
            werden protokolliert, aber nicht zugestellt.
          </span>
        </div>
      )}
      {error && (
        <div className="mb-4 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-800 ring-1 ring-red-200">
          {error}
        </div>
      )}

      <div className="space-y-3">
        {states.map(state => {
          const request = sent[state.buyer.id];
          const { evaluation } = state;
          let badge: { label: string; cls: string };
          if (request) {
            badge =
              request.delivery === 'sent'
                ? { label: 'Anfrage zugestellt', cls: 'bg-emerald-50 text-emerald-700' }
                : { label: 'Anfrage protokolliert', cls: 'bg-sky-50 text-sky-700' };
          } else if (evaluation.eligible) {
            badge = { label: 'Bereit zum Versand', cls: 'bg-emerald-100 text-emerald-800' };
          } else {
            badge = { label: 'Wartet', cls: 'bg-slate-100 text-ink-muted' };
          }
          return (
            <article key={state.buyer.id} className="card">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-semibold text-ink">{state.buyer.name}</h3>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${badge.cls}`}>
                      {badge.label}
                    </span>
                  </div>
                  <ul className="mt-3 flex flex-wrap gap-2">
                    {evaluation.conditions.map(c => (
                      <li
                        key={c.key}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs ring-1 ${
                          c.met
                            ? 'bg-emerald-50 text-emerald-800 ring-emerald-200'
                            : 'bg-white text-ink-soft ring-slate-200'
                        }`}
                        title={c.label}
                      >
                        {c.met ? (
                          <CheckIcon className="h-3.5 w-3.5" strokeWidth={3} />
                        ) : (
                          <ClockIcon className="h-3.5 w-3.5 text-ink-muted" />
                        )}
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
                  <button
                    type="button"
                    onClick={() => openPreview(state.buyer.id)}
                    className="btn-secondary text-xs"
                  >
                    Mail-Vorschau
                  </button>
                  <button
                    type="button"
                    disabled={!evaluation.eligible || Boolean(request) || busy === state.buyer.id}
                    onClick={() => send(state)}
                    className="btn-primary inline-flex items-center gap-1.5 text-xs disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <MailIcon className="h-3.5 w-3.5" />
                    {busy === state.buyer.id ? 'Sende…' : request ? 'Gesendet' : 'Anfrage senden'}
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      <p className="mt-3 text-xs text-ink-muted">
        Tipp für die Demo: Im Käufer-Dashboard „Übergabeprotokoll vorbereiten“ und mindestens fünf
        Meilensteine abhaken, einmal den KI-Chat nutzen, dann hier „+7 Tage“ klicken.
      </p>

      {preview && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Vorschau der Bewertungs-Mail"
          onClick={() => setPreview(null)}
        >
          <div
            className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
              <div className="min-w-0 text-sm">
                <div className="text-xs text-ink-muted">An: {preview.to}</div>
                <div className="truncate font-semibold text-ink">{preview.subject}</div>
              </div>
              <button
                type="button"
                onClick={() => setPreview(null)}
                className="rounded-full p-1 text-ink-muted hover:bg-slate-100"
                aria-label="Schließen"
              >
                <XIcon className="h-4 w-4" />
              </button>
            </div>
            <iframe
              title="Mail-Vorschau"
              sandbox=""
              srcDoc={preview.html}
              className="h-[60vh] w-full border-0"
            />
          </div>
        </div>
      )}
    </section>
  );
}
