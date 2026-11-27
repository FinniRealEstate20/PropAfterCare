import { getDataStore } from '@/lib/db';
import type { ReviewRequestRecord, ReviewTriggerSource } from '@/lib/db';
import { mockBroker, mockBuyers } from '@/lib/mockData';
import { sendMail } from '@/lib/mailer';
import { buildReviewEmail } from './email';
import { evaluateReviewTrigger, type TriggerEvaluation } from './trigger';
import { buildTriggerState, type BuyerTriggerState } from './state';

export { buildTriggerState, type BuyerTriggerState };
import { findActiveRequest, recordReviewRequest } from './server';
import type { Buyer } from '@/types';

/**
 * Gemeinsame Versandlogik für Cockpit-Button und Cron-Job.
 * Quelle der Wahrheit ist ausschließlich der Server-Stand
 * (Meilensteine + Chat-Nutzung im DataStore) – nie Angaben des Browsers.
 */

export async function loadTriggerState(buyer: Buyer): Promise<BuyerTriggerState> {
  const store = getDataStore();
  const [states, chat] = await Promise.all([
    store.getMilestoneStates(buyer.id),
    store.getChatUsage()
  ]);
  return buildTriggerState(buyer, states, chat[buyer.id]);
}

export type ProcessOutcome =
  | { kind: 'sent'; request: ReviewRequestRecord }
  | { kind: 'duplicate'; request: ReviewRequestRecord }
  | { kind: 'not_eligible'; evaluation: TriggerEvaluation }
  | { kind: 'failed'; request: ReviewRequestRecord; error: string };

export async function processReviewRequest(
  buyer: Buyer,
  opts: { now: Date; source: ReviewTriggerSource }
): Promise<ProcessOutcome> {
  const existing = await findActiveRequest(buyer.id);
  if (existing) return { kind: 'duplicate', request: existing };

  const state = await loadTriggerState(buyer);
  const evaluation = evaluateReviewTrigger({ ...state, now: opts.now });
  if (!evaluation.eligible) return { kind: 'not_eligible', evaluation };

  const email = buildReviewEmail({ broker: mockBroker, buyer });
  const delivery = await sendMail(email);
  const request = await recordReviewRequest({
    buyerId: buyer.id,
    brokerId: mockBroker.id,
    to: email.to,
    subject: email.subject,
    delivery: delivery.mode,
    source: opts.source,
    providerId: delivery.mode === 'sent' ? delivery.providerId : undefined,
    error: delivery.mode === 'failed' ? delivery.error : undefined,
    conditionsSnapshot: {
      doneCount: evaluation.doneCount,
      movedInAt: state.movedInAt,
      aiChatUsed: state.aiChatUsed
    }
  });
  console.log(`[review-trigger] ${request.id} ${buyer.id} ${request.delivery} (${opts.source})`);
  if (delivery.mode === 'failed') return { kind: 'failed', request, error: delivery.error };
  return { kind: 'sent', request };
}

/** Ein Durchlauf über alle Käufer (Cron). Fehler bei einem Käufer stoppen den Rest nicht. */
export async function runReviewTrigger(now = new Date()) {
  const results: { buyerId: string; outcome: ProcessOutcome['kind']; detail?: string }[] = [];
  for (const buyer of mockBuyers) {
    try {
      const outcome = await processReviewRequest(buyer, { now, source: 'cron' });
      results.push({
        buyerId: buyer.id,
        outcome: outcome.kind,
        detail:
          outcome.kind === 'not_eligible'
            ? outcome.evaluation.conditions.filter(c => !c.met).map(c => c.detail).join('; ')
            : outcome.kind === 'failed'
              ? outcome.error
              : outcome.request.id
      });
    } catch (err) {
      results.push({ buyerId: buyer.id, outcome: 'failed', detail: err instanceof Error ? err.message : 'error' });
    }
  }
  return results;
}
