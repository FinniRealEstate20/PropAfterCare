import { randomBytes } from 'node:crypto';
import { getDataStore } from '@/lib/db';
import type { ReviewRequestRecord } from '@/lib/db';

export type { ReviewRequestRecord };

export function makeReviewRequestId(): string {
  return `REV-${randomBytes(4).toString('hex').toUpperCase()}`;
}

/** Pro Käufer höchstens eine erfolgreiche Anfrage (kein Spam). */
export function findActiveRequest(buyerId: string) {
  return getDataStore().findActiveReviewRequest(buyerId);
}

export function recordReviewRequest(input: Omit<ReviewRequestRecord, 'id' | 'createdAt'>) {
  return getDataStore().insertReviewRequest({
    ...input,
    id: makeReviewRequestId(),
    createdAt: new Date().toISOString()
  });
}

export function listReviewRequests(brokerId?: string) {
  return getDataStore().listReviewRequests(brokerId);
}

export function clearReviewRequests() {
  return getDataStore().clearReviewRequests();
}
