import { NextResponse } from 'next/server';
import { getBuyer, mockBroker } from '@/lib/mockData';
import { buildReviewEmail } from '@/lib/reputation/email';
import { isMailerConfigured } from '@/lib/mailer';
import { clearReviewRequests, listReviewRequests } from '@/lib/reputation/server';
import { processReviewRequest } from '@/lib/reputation/runner';
import { DEMO_DISABLED_RESPONSE, isDemoMode } from '@/lib/demoMode';
import type { ReviewRequestRecord } from '@/lib/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Demo-Zeitreise: maximal so weit darf der Client die Uhr vorstellen.
const MAX_SIMULATED_AHEAD_MS = 60 * 24 * 60 * 60 * 1000;

function resolveNow(simulated: unknown): Date {
  const real = Date.now();
  if (!isDemoMode() || typeof simulated !== 'string') return new Date(real);
  const ts = new Date(simulated).getTime();
  if (!Number.isFinite(ts) || ts < real - 60_000 || ts > real + MAX_SIMULATED_AHEAD_MS) {
    return new Date(real);
  }
  return new Date(ts);
}

function serialize(r: ReviewRequestRecord) {
  return {
    id: r.id,
    buyerId: r.buyerId,
    to: r.to,
    subject: r.subject,
    delivery: r.delivery,
    source: r.source,
    error: r.error,
    createdAt: r.createdAt
  };
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const previewFor = url.searchParams.get('preview');
  const mailer = isMailerConfigured() ? 'resend' : 'preview';
  if (previewFor) {
    const buyer = getBuyer(previewFor);
    if (!buyer) return NextResponse.json({ error: 'unknown_buyer' }, { status: 404 });
    return NextResponse.json({ email: buildReviewEmail({ broker: mockBroker, buyer }), mailer });
  }
  const items = (await listReviewRequests(mockBroker.id)).map(serialize);
  return NextResponse.json({ count: items.length, items, mailer, demoMode: isDemoMode() });
}

/**
 * Manueller Versand aus dem Cockpit. Der Browser liefert nur die Käufer-ID
 * (und im Demo-Modus eine simulierte Uhrzeit) – die Bedingungen prüft der
 * Server ausschließlich anhand seines eigenen Datenstands.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    buyerId?: string;
    simulatedNow?: string;
  } | null;
  const buyer = typeof body?.buyerId === 'string' ? getBuyer(body.buyerId) : undefined;
  if (!buyer) return NextResponse.json({ error: 'unknown_buyer' }, { status: 404 });

  const outcome = await processReviewRequest(buyer, {
    now: resolveNow(body?.simulatedNow),
    source: 'cockpit'
  });
  switch (outcome.kind) {
    case 'sent':
      return NextResponse.json({ ok: true, request: serialize(outcome.request) });
    case 'duplicate':
      return NextResponse.json({ ok: true, duplicate: true, request: serialize(outcome.request) });
    case 'not_eligible':
      return NextResponse.json(
        { error: 'not_eligible', conditions: outcome.evaluation.conditions },
        { status: 409 }
      );
    case 'failed':
      return NextResponse.json(
        { error: 'delivery_failed', detail: outcome.error, request: serialize(outcome.request) },
        { status: 502 }
      );
  }
}

export async function DELETE() {
  if (!isDemoMode()) return NextResponse.json(DEMO_DISABLED_RESPONSE, { status: 403 });
  await clearReviewRequests();
  return NextResponse.json({ ok: true });
}
