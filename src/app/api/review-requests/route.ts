import { NextResponse } from 'next/server';

import { getSession } from '@/lib/auth/getUser';
import { DEMO_DISABLED_RESPONSE, isDemoMode } from '@/lib/demoMode';
import { getDemoStore } from '@/lib/demoStore';
import { emailEnabled } from '@/lib/email/client';
import { getBuyer, mockBroker } from '@/lib/mockData';
import { buildReviewEmail } from '@/lib/reputation/email';
import {
  listDemoRequests,
  listOrgTriggerViews,
  processDemo,
  processRealForOrg,
  type ProcessOutcome
} from '@/lib/reputation/service';
import type { MilestoneStatus } from '@/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const STATUSES: MilestoneStatus[] = ['open', 'in_progress', 'done'];
const MAX_SIMULATED_AHEAD_MS = 60 * 86_400_000;

function respond(outcome: ProcessOutcome | null) {
  if (!outcome) return NextResponse.json({ error: 'unknown_buyer' }, { status: 404 });
  switch (outcome.kind) {
    case 'sent':
      return NextResponse.json({ ok: true, request: outcome.request });
    case 'duplicate':
      return NextResponse.json({ ok: true, duplicate: true, request: outcome.request });
    case 'not_eligible':
      return NextResponse.json({ error: 'not_eligible', conditions: outcome.evaluation.conditions }, { status: 409 });
    case 'no_review_url':
      return NextResponse.json({ error: 'no_review_url' }, { status: 422 });
    case 'failed':
      return NextResponse.json({ error: 'delivery_failed', detail: outcome.error, request: outcome.request }, { status: 502 });
  }
}

/**
 * GET  → eingeloggter Makler: Trigger-Stand + Anfragen seiner Org (Server-Daten)
 *        sonst: Demo-Anfragen. ?preview=<mockBuyerId> liefert die Demo-Mail.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const previewFor = url.searchParams.get('preview');
  if (previewFor) {
    const buyer = getBuyer(previewFor);
    if (!buyer) return NextResponse.json({ error: 'unknown_buyer' }, { status: 404 });
    return NextResponse.json({ email: buildReviewEmail({ broker: mockBroker, buyer }) });
  }
  const session = await getSession();
  if (session?.role === 'broker' && session.orgId) {
    try {
      const buyers = await listOrgTriggerViews(session.orgId);
      return NextResponse.json({ mode: 'real', mailer: emailEnabled() ? 'resend' : 'preview', buyers });
    } catch (err) {
      // z. B. Migration 0004 noch nicht eingespielt
      console.error('[review-requests]', err);
      return NextResponse.json({ mode: 'real', mailer: 'preview', buyers: [], error: 'unavailable' }, { status: 503 });
    }
  }
  return NextResponse.json({ mode: 'demo', mailer: 'preview', demoMode: isDemoMode(), items: await listDemoRequests() });
}

/**
 * POST → eingeloggter Makler: { buyerId } – Bedingungen prüft der Server aus der DB.
 *        Demo: { buyerId, milestones, movedInAt, aiChatUsed, simulatedNow } – nie echter Versand.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    buyerId?: string;
    milestones?: { id?: string; status?: string }[];
    movedInAt?: string | null;
    aiChatUsed?: boolean;
    simulatedNow?: string;
  } | null;
  if (!body || typeof body.buyerId !== 'string') {
    return NextResponse.json({ error: 'invalid_request' }, { status: 400 });
  }

  const session = await getSession();
  if (session?.role === 'broker' && session.orgId) {
    return respond(await processRealForOrg(session.orgId, body.buyerId));
  }
  if (!getBuyer(body.buyerId)) return NextResponse.json({ error: 'unknown_buyer' }, { status: 404 });

  const real = Date.now();
  let now = new Date(real);
  if (isDemoMode() && typeof body.simulatedNow === 'string') {
    const ts = new Date(body.simulatedNow).getTime();
    if (Number.isFinite(ts) && ts >= real - 60_000 && ts <= real + MAX_SIMULATED_AHEAD_MS) now = new Date(ts);
  }
  const milestones = (Array.isArray(body.milestones) ? body.milestones : [])
    .filter((m): m is { id: string; status: MilestoneStatus } => typeof m?.id === 'string' && STATUSES.includes(m.status as MilestoneStatus));
  return respond(
    await processDemo({
      buyerId: body.buyerId,
      milestones,
      movedInAt: typeof body.movedInAt === 'string' ? body.movedInAt : null,
      aiChatUsed: body.aiChatUsed === true,
      now
    })
  );
}

export async function DELETE() {
  if (!isDemoMode()) return NextResponse.json(DEMO_DISABLED_RESPONSE, { status: 403 });
  await getDemoStore().clearReviewRequests();
  return NextResponse.json({ ok: true });
}
