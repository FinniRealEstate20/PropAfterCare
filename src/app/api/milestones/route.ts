import { NextResponse } from 'next/server';
import { getDataStore } from '@/lib/db';
import { getActiveBuyer } from '@/lib/activeBuyer';
import { getBuyer } from '@/lib/mockData';
import { DEMO_DISABLED_RESPONSE, isDemoMode } from '@/lib/demoMode';
import type { MilestoneStatus } from '@/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const STATUSES: MilestoneStatus[] = ['open', 'in_progress', 'done'];

/**
 * Meilenstein-Stand pro Käufer (geräteübergreifend).
 * MVP ohne Login: Der Käufer ergibt sich aus dem Cookie `pac-active-buyer`.
 * Mit Supabase-Auth → aus der Sitzung ableiten.
 *
 * GET              → Stand aller Käufer + Chat-Nutzung (Makler-Cockpit)
 * GET ?buyerId=…   → Stand eines Käufers
 * POST             → { milestoneId, status } für den aktiven Käufer
 * DELETE           → Stand des aktiven Käufers zurücksetzen; ?all=1 nur im Demo-Modus
 */
export async function GET(request: Request) {
  const store = getDataStore();
  const buyerId = new URL(request.url).searchParams.get('buyerId');
  if (buyerId) {
    if (!getBuyer(buyerId)) return NextResponse.json({ error: 'unknown_buyer' }, { status: 404 });
    return NextResponse.json({ buyerId, states: await store.getMilestoneStates(buyerId) });
  }
  const [states, chatUsage] = await Promise.all([store.getAllMilestoneStates(), store.getChatUsage()]);
  return NextResponse.json({ states, chatUsage });
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    milestoneId?: string;
    status?: string;
  } | null;
  const buyer = await getActiveBuyer();
  const milestoneId = body?.milestoneId;
  if (!milestoneId || !buyer.milestones.some(m => m.id === milestoneId)) {
    return NextResponse.json({ error: 'unknown_milestone' }, { status: 400 });
  }
  if (!STATUSES.includes(body?.status as MilestoneStatus)) {
    return NextResponse.json({ error: 'invalid_status' }, { status: 400 });
  }
  const state = await getDataStore().setMilestoneStatus(
    buyer.id,
    milestoneId,
    body!.status as MilestoneStatus
  );
  return NextResponse.json({ ok: true, buyerId: buyer.id, milestoneId, state });
}

export async function DELETE(request: Request) {
  const all = new URL(request.url).searchParams.get('all') === '1';
  if (all) {
    if (!isDemoMode()) return NextResponse.json(DEMO_DISABLED_RESPONSE, { status: 403 });
    await getDataStore().resetMilestones();
    return NextResponse.json({ ok: true, scope: 'all' });
  }
  const buyer = await getActiveBuyer();
  await getDataStore().resetMilestones(buyer.id);
  return NextResponse.json({ ok: true, scope: buyer.id });
}
