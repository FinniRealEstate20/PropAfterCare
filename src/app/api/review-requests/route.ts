import { NextResponse } from 'next/server';
import { getBuyer, mockBroker } from '@/lib/mockData';
import { evaluateReviewTrigger } from '@/lib/reputation/trigger';
import { buildReviewEmail } from '@/lib/reputation/email';
import { isMailerConfigured, sendMail } from '@/lib/mailer';
import {
  clearReviewRequests,
  findActiveRequest,
  listReviewRequests,
  recordReviewRequest
} from '@/lib/reputation/server';
import type { MilestoneStatus } from '@/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const STATUSES: MilestoneStatus[] = ['open', 'in_progress', 'done'];
// Demo-Zeitreise: maximal so weit darf der Client die Uhr vorstellen.
const MAX_SIMULATED_AHEAD_MS = 60 * 24 * 60 * 60 * 1000;

interface PostBody {
  buyerId?: string;
  milestones?: { id?: string; status?: string }[];
  movedInAt?: string | null;
  aiChatUsed?: boolean;
  simulatedNow?: string;
}

function resolveNow(simulated: unknown): Date {
  const real = Date.now();
  if (typeof simulated !== 'string') return new Date(real);
  const ts = new Date(simulated).getTime();
  if (!Number.isFinite(ts) || ts < real - 60_000 || ts > real + MAX_SIMULATED_AHEAD_MS) {
    return new Date(real);
  }
  return new Date(ts);
}

function serialize(r: ReturnType<typeof listReviewRequests>[number]) {
  return {
    id: r.id,
    buyerId: r.buyerId,
    to: r.to,
    subject: r.subject,
    delivery: r.delivery,
    error: r.error,
    createdAt: r.createdAt
  };
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const previewFor = url.searchParams.get('preview');
  if (previewFor) {
    const buyer = getBuyer(previewFor);
    if (!buyer) return NextResponse.json({ error: 'unknown_buyer' }, { status: 404 });
    const email = buildReviewEmail({ broker: mockBroker, buyer });
    return NextResponse.json({ email, mailer: isMailerConfigured() ? 'resend' : 'preview' });
  }
  const items = listReviewRequests(mockBroker.id).map(serialize);
  return NextResponse.json({
    count: items.length,
    items,
    mailer: isMailerConfigured() ? 'resend' : 'preview'
  });
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as PostBody | null;
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }
  const buyer = typeof body.buyerId === 'string' ? getBuyer(body.buyerId) : undefined;
  if (!buyer) return NextResponse.json({ error: 'unknown_buyer' }, { status: 404 });

  const existing = findActiveRequest(buyer.id);
  if (existing) {
    return NextResponse.json({ ok: true, duplicate: true, request: serialize(existing) });
  }

  // Client-Status nur für bekannte Meilensteine dieses Käufers übernehmen.
  const reported = new Map<string, MilestoneStatus>();
  for (const m of Array.isArray(body.milestones) ? body.milestones : []) {
    if (typeof m?.id === 'string' && STATUSES.includes(m.status as MilestoneStatus)) {
      reported.set(m.id, m.status as MilestoneStatus);
    }
  }
  const milestones = buyer.milestones.map(m => ({
    id: m.id,
    status: reported.get(m.id) ?? m.status
  }));
  const movedInAt = typeof body.movedInAt === 'string' ? body.movedInAt : null;
  const aiChatUsed = buyer.aiChatUsed || body.aiChatUsed === true;

  // Server-seitige Re-Validierung: Der Client darf den Versand nicht erzwingen.
  const evaluation = evaluateReviewTrigger({
    milestones,
    movedInAt,
    aiChatUsed,
    now: resolveNow(body.simulatedNow)
  });
  if (!evaluation.eligible) {
    return NextResponse.json(
      { error: 'not_eligible', conditions: evaluation.conditions },
      { status: 409 }
    );
  }

  const email = buildReviewEmail({ broker: mockBroker, buyer });
  const delivery = await sendMail(email);
  const record = recordReviewRequest({
    buyerId: buyer.id,
    brokerId: mockBroker.id,
    to: email.to,
    subject: email.subject,
    delivery: delivery.mode,
    providerId: delivery.mode === 'sent' ? delivery.providerId : undefined,
    error: delivery.mode === 'failed' ? delivery.error : undefined,
    conditionsSnapshot: { doneCount: evaluation.doneCount, movedInAt, aiChatUsed }
  });

  console.log(`[review-requests] ${record.id} ${buyer.id} ${record.delivery}`);

  if (delivery.mode === 'failed') {
    return NextResponse.json(
      { error: 'delivery_failed', detail: delivery.error, request: serialize(record) },
      { status: 502 }
    );
  }
  return NextResponse.json({ ok: true, request: serialize(record) });
}

export async function DELETE() {
  clearReviewRequests();
  return NextResponse.json({ ok: true });
}
