import { randomBytes } from 'node:crypto';

import { sendEmail, emailEnabled } from '@/lib/email/client';
import { getDemoStore } from '@/lib/demoStore';
import { buildMilestonesFor } from '@/lib/milestones';
import { getBuyer, mockBroker } from '@/lib/mockData';
import { createSupabaseServiceClient } from '@/lib/supabase/service';
import type { Broker, Milestone, MilestoneStatus, PropertyType } from '@/types';

import { buildReviewEmail } from './email';
import { MIN_DAYS_AFTER_MOVE_IN, MOVE_IN_MILESTONE, evaluateReviewTrigger, type TriggerEvaluation } from './trigger';

/**
 * Bewertungs-Trigger – Ausführung.
 *
 * Echte Käufer (Supabase): Bedingungen ausschließlich aus der Datenbank
 *   (buyer_milestones.completed_at der Übergabe, ai_chat_first_used_at).
 *   Versand über Resend im Namen des Maklers; protokolliert in review_requests.
 * Demo-Käufer (Beispieldaten ohne Login): Stand kommt aus dem Browser,
 *   Mails werden NIE verschickt, nur als Vorschau protokolliert.
 */

export type ReviewDelivery = 'sent' | 'preview' | 'failed';
export type ReviewSource = 'cockpit' | 'cron';

export interface ReviewRequestDTO {
  id: string;
  buyerId: string;
  to: string;
  subject: string;
  delivery: ReviewDelivery;
  source: ReviewSource;
  error?: string;
  createdAt: string;
}

export interface BuyerTriggerView {
  buyerId: string;
  name: string;
  evaluation: TriggerEvaluation;
  request?: ReviewRequestDTO;
}

export type ProcessOutcome =
  | { kind: 'sent'; request: ReviewRequestDTO }
  | { kind: 'duplicate'; request: ReviewRequestDTO }
  | { kind: 'not_eligible'; evaluation: TriggerEvaluation }
  | { kind: 'failed'; request: ReviewRequestDTO; error: string }
  | { kind: 'no_review_url' };

const newPublicId = () => `REV-${randomBytes(4).toString('hex').toUpperCase()}`;
const DB_TO_APP: Record<string, MilestoneStatus> = { pending: 'open', in_progress: 'in_progress', done: 'done', skipped: 'done' };

// ── Echte Käufer (Supabase) ───────────────────────────────────────────────

interface RealBuyerState {
  buyerId: string;
  orgId: string;
  name: string;
  email: string;
  address: string;
  milestones: Pick<Milestone, 'id' | 'status'>[];
  movedInAt: string | null;
  aiChatUsed: boolean;
}

interface BuyerRow {
  user_id: string;
  org_id: string;
  full_name: string;
  email: string;
  property_type: PropertyType | null;
  ai_chat_first_used_at: string | null;
  address_new: { street?: string; houseNumber?: string } | null;
}

interface ReviewRow {
  public_id: string;
  buyer_id: string;
  recipient: string;
  subject: string;
  delivery: ReviewDelivery;
  source: ReviewSource;
  error: string | null;
  created_at: string;
}

const rowToDTO = (r: ReviewRow): ReviewRequestDTO => ({
  id: r.public_id,
  buyerId: r.buyer_id,
  to: r.recipient,
  subject: r.subject,
  delivery: r.delivery,
  source: r.source,
  error: r.error ?? undefined,
  createdAt: r.created_at
});

async function loadRealStates(filter: { orgId?: string; buyerId?: string }): Promise<RealBuyerState[]> {
  const db = createSupabaseServiceClient();
  let q = db
    .from('buyer_profiles')
    .select('user_id, org_id, full_name, email, property_type, ai_chat_first_used_at, address_new');
  if (filter.orgId) q = q.eq('org_id', filter.orgId);
  if (filter.buyerId) q = q.eq('user_id', filter.buyerId);
  const { data: buyers, error } = await q;
  if (error) throw new Error(`buyer_profiles: ${error.message}`);
  const rows = (buyers ?? []) as BuyerRow[];
  if (rows.length === 0) return [];

  const { data: ms, error: msErr } = await db
    .from('buyer_milestones')
    .select('buyer_id, milestone_key, status, completed_at')
    .in('buyer_id', rows.map(r => r.user_id));
  if (msErr) throw new Error(`buyer_milestones: ${msErr.message}`);
  const byBuyer = new Map<string, Map<string, { status: MilestoneStatus; completedAt: string | null }>>();
  for (const m of (ms ?? []) as { buyer_id: string; milestone_key: string; status: string; completed_at: string | null }[]) {
    if (!byBuyer.has(m.buyer_id)) byBuyer.set(m.buyer_id, new Map());
    byBuyer.get(m.buyer_id)!.set(m.milestone_key, { status: DB_TO_APP[m.status] ?? 'open', completedAt: m.completed_at });
  }

  return rows.map(r => {
    const stored = byBuyer.get(r.user_id) ?? new Map();
    const moveIn = stored.get(MOVE_IN_MILESTONE);
    return {
      buyerId: r.user_id,
      orgId: r.org_id,
      name: r.full_name,
      email: r.email,
      address: [r.address_new?.street, r.address_new?.houseNumber].filter(Boolean).join(' '),
      milestones: buildMilestonesFor(r.property_type ?? 'ownUse').map(m => ({
        id: m.id,
        status: stored.get(m.id)?.status ?? 'open'
      })),
      movedInAt: moveIn?.status === 'done' ? moveIn.completedAt : null,
      aiChatUsed: Boolean(r.ai_chat_first_used_at)
    };
  });
}

async function brokerForOrg(orgId: string): Promise<Pick<Broker, 'name' | 'company' | 'email' | 'phone' | 'googleReviewUrl'> | null> {
  const db = createSupabaseServiceClient();
  const { data } = await db
    .from('broker_profiles')
    .select('user_id, full_name, company, phone, google_review_url')
    .eq('org_id', orgId)
    .limit(1)
    .maybeSingle<{ user_id: string; full_name: string; company: string | null; phone: string | null; google_review_url: string | null }>();
  if (!data?.google_review_url) return null;
  const { data: user } = await db.auth.admin.getUserById(data.user_id);
  return {
    name: data.full_name,
    company: data.company ?? '',
    email: user?.user?.email ?? '',
    phone: data.phone ?? '',
    googleReviewUrl: data.google_review_url
  };
}

async function findActiveReal(buyerId: string): Promise<ReviewRequestDTO | undefined> {
  const db = createSupabaseServiceClient();
  const { data } = await db
    .from('review_requests')
    .select('public_id, buyer_id, recipient, subject, delivery, source, error, created_at')
    .eq('buyer_id', buyerId)
    .neq('delivery', 'failed')
    .limit(1)
    .maybeSingle<ReviewRow>();
  return data ? rowToDTO(data) : undefined;
}

async function processReal(state: RealBuyerState, now: Date, source: ReviewSource): Promise<ProcessOutcome> {
  const existing = await findActiveReal(state.buyerId);
  if (existing) return { kind: 'duplicate', request: existing };
  const evaluation = evaluateReviewTrigger({ ...state, now });
  if (!evaluation.eligible) return { kind: 'not_eligible', evaluation };
  const broker = await brokerForOrg(state.orgId);
  if (!broker) return { kind: 'no_review_url' };

  const email = buildReviewEmail({ broker, buyer: { name: state.name, email: state.email, address: state.address } });
  let delivery: ReviewDelivery = 'preview';
  let providerId: string | undefined;
  let error: string | undefined;
  if (emailEnabled()) {
    const res = await sendEmail({ to: email.to, subject: email.subject, html: email.html, text: email.text, replyTo: email.replyTo || undefined });
    delivery = res.ok ? 'sent' : 'failed';
    providerId = res.id;
    error = res.error;
  }
  const db = createSupabaseServiceClient();
  const row = {
    public_id: newPublicId(),
    org_id: state.orgId,
    buyer_id: state.buyerId,
    recipient: email.to,
    subject: email.subject,
    delivery,
    source,
    provider_id: providerId ?? null,
    error: error ?? null,
    conditions_snapshot: { doneCount: evaluation.doneCount, movedInAt: state.movedInAt, aiChatUsed: state.aiChatUsed }
  };
  const { data, error: insErr } = await db
    .from('review_requests')
    .insert(row)
    .select('public_id, buyer_id, recipient, subject, delivery, source, error, created_at')
    .single<ReviewRow>();
  if (insErr) {
    // Unique-Index greift bei parallelem Versand → als Duplikat behandeln
    const dup = await findActiveReal(state.buyerId);
    if (dup) return { kind: 'duplicate', request: dup };
    throw new Error(`review_requests: ${insErr.message}`);
  }
  const request = rowToDTO(data);
  console.log(`[review-trigger] ${request.id} ${state.buyerId} ${delivery} (${source})`);
  return delivery === 'failed' ? { kind: 'failed', request, error: error ?? 'unknown' } : { kind: 'sent', request };
}

/** Cockpit eines eingeloggten Maklers: Stand + Anfragen aller Käufer seiner Org. */
export async function listOrgTriggerViews(orgId: string, now = new Date()): Promise<BuyerTriggerView[]> {
  const states = await loadRealStates({ orgId });
  const db = createSupabaseServiceClient();
  const { data } = await db
    .from('review_requests')
    .select('public_id, buyer_id, recipient, subject, delivery, source, error, created_at')
    .eq('org_id', orgId)
    .order('created_at', { ascending: false });
  const requests = ((data ?? []) as ReviewRow[]).map(rowToDTO);
  return states.map(s => ({
    buyerId: s.buyerId,
    name: s.name,
    evaluation: evaluateReviewTrigger({ ...s, now }),
    request: requests.find(r => r.buyerId === s.buyerId && r.delivery !== 'failed')
  }));
}

/** Manueller Versand durch den Makler – nur für Käufer seiner eigenen Org. */
export async function processRealForOrg(orgId: string, buyerId: string): Promise<ProcessOutcome | null> {
  const [state] = await loadRealStates({ orgId, buyerId });
  if (!state) return null;
  return processReal(state, new Date(), 'cockpit');
}

/** Täglicher Cron über alle Käufer, deren Übergabe ≥ 7 Tage zurückliegt. */
export async function runRealReviewTrigger(now = new Date()) {
  const db = createSupabaseServiceClient();
  const cutoff = new Date(now.getTime() - MIN_DAYS_AFTER_MOVE_IN * 86_400_000).toISOString();
  const { data, error } = await db
    .from('buyer_milestones')
    .select('buyer_id')
    .eq('milestone_key', MOVE_IN_MILESTONE)
    .eq('status', 'done')
    .lte('completed_at', cutoff);
  if (error) throw new Error(`buyer_milestones: ${error.message}`);
  const results: { buyerId: string; outcome: ProcessOutcome['kind']; detail?: string }[] = [];
  for (const { buyer_id } of (data ?? []) as { buyer_id: string }[]) {
    try {
      const [state] = await loadRealStates({ buyerId: buyer_id });
      if (!state) continue;
      const o = await processReal(state, now, 'cron');
      results.push({
        buyerId: buyer_id,
        outcome: o.kind,
        detail: o.kind === 'not_eligible'
          ? o.evaluation.conditions.filter(c => !c.met).map(c => c.detail).join('; ')
          : o.kind === 'failed' ? o.error : o.kind === 'no_review_url' ? 'Makler hat keinen Google-Bewertungslink' : o.request.id
      });
    } catch (err) {
      results.push({ buyerId: buyer_id, outcome: 'failed', detail: err instanceof Error ? err.message : 'error' });
    }
  }
  return results;
}

// ── Demo-Käufer (Beispieldaten) ───────────────────────────────────────────

export async function listDemoRequests(): Promise<ReviewRequestDTO[]> {
  return (await getDemoStore().listReviewRequests(mockBroker.id)).map(r => ({
    id: r.id,
    buyerId: r.buyerId,
    to: r.to,
    subject: r.subject,
    delivery: r.delivery,
    source: r.source,
    error: r.error,
    createdAt: r.createdAt
  }));
}

/**
 * Demo-Versand. Der Stand stammt aus dem Browser (Beispiel-Käufer leben im
 * localStorage); deshalb wird hier nie eine echte Mail verschickt.
 */
export async function processDemo(input: {
  buyerId: string;
  milestones: { id: string; status: MilestoneStatus }[];
  movedInAt: string | null;
  aiChatUsed: boolean;
  now: Date;
}): Promise<ProcessOutcome | null> {
  const buyer = getBuyer(input.buyerId);
  if (!buyer) return null;
  const store = getDemoStore();
  const existing = await store.findActiveReviewRequest(buyer.id);
  if (existing) return { kind: 'duplicate', request: existing };

  const reported = new Map(input.milestones.map(m => [m.id, m.status]));
  const milestones = buyer.milestones.map(m => ({ id: m.id, status: reported.get(m.id) ?? m.status }));
  const aiChatUsed = buyer.aiChatUsed || input.aiChatUsed;
  const evaluation = evaluateReviewTrigger({ milestones, movedInAt: input.movedInAt, aiChatUsed, now: input.now });
  if (!evaluation.eligible) return { kind: 'not_eligible', evaluation };

  const email = buildReviewEmail({ broker: mockBroker, buyer });
  const request = await store.insertReviewRequest({
    id: newPublicId(),
    buyerId: buyer.id,
    brokerId: mockBroker.id,
    to: email.to,
    subject: email.subject,
    delivery: 'preview',
    source: 'cockpit',
    conditionsSnapshot: { doneCount: evaluation.doneCount, movedInAt: input.movedInAt, aiChatUsed },
    createdAt: new Date().toISOString()
  });
  return { kind: 'sent', request };
}
