import { randomBytes } from 'node:crypto';
import type { MailDelivery } from '@/lib/mailer';

/**
 * Server-Store für versendete Bewertungsanfragen.
 * MVP: In-Memory (globalThis). Ziel-Schema: Tabelle `review_requests`
 * (siehe supabase/migrations/0001_init.sql).
 */

export interface ReviewRequestRecord {
  id: string;
  buyerId: string;
  brokerId: string;
  to: string;
  subject: string;
  delivery: MailDelivery['mode'];
  providerId?: string;
  error?: string;
  conditionsSnapshot: { doneCount: number; movedInAt: string | null; aiChatUsed: boolean };
  createdAt: string;
}

interface Store {
  list: ReviewRequestRecord[];
}

function getStore(): Store {
  const g = globalThis as unknown as { __pacReviewRequests?: Store };
  if (!g.__pacReviewRequests) g.__pacReviewRequests = { list: [] };
  return g.__pacReviewRequests;
}

/** Pro Käufer wird höchstens eine erfolgreiche Anfrage verschickt (kein Spam). */
export function findActiveRequest(buyerId: string): ReviewRequestRecord | undefined {
  return getStore().list.find(r => r.buyerId === buyerId && r.delivery !== 'failed');
}

export function recordReviewRequest(
  input: Omit<ReviewRequestRecord, 'id' | 'createdAt'>
): ReviewRequestRecord {
  const record: ReviewRequestRecord = {
    ...input,
    id: `REV-${randomBytes(4).toString('hex').toUpperCase()}`,
    createdAt: new Date().toISOString()
  };
  getStore().list.unshift(record);
  return record;
}

export function listReviewRequests(brokerId?: string): ReviewRequestRecord[] {
  const list = getStore().list;
  return brokerId ? list.filter(r => r.brokerId === brokerId) : [...list];
}

export function clearReviewRequests() {
  getStore().list = [];
}
