import type { Buyer, Milestone } from '@/types';
import { MOVE_IN_MILESTONE } from './trigger';

/** Pure Zusammenführung von Katalog-Seed + gespeichertem Stand (Client und Server). */

export interface StoredMilestoneState {
  status: Milestone['status'];
  doneAt: string | null;
}

export interface BuyerTriggerState {
  buyerId: string;
  milestones: Pick<Milestone, 'id' | 'status'>[];
  movedInAt: string | null;
  aiChatUsed: boolean;
}

export function buildTriggerState(
  buyer: Buyer,
  states: Record<string, StoredMilestoneState>,
  chatUsedAt: string | undefined
): BuyerTriggerState {
  return {
    buyerId: buyer.id,
    milestones: buyer.milestones.map(m => ({ id: m.id, status: states[m.id]?.status ?? m.status })),
    movedInAt:
      states[MOVE_IN_MILESTONE]?.status === 'done' ? states[MOVE_IN_MILESTONE].doneAt : null,
    aiChatUsed: buyer.aiChatUsed || Boolean(chatUsedAt)
  };
}
