import { randomBytes } from 'node:crypto';
import { getDataStore } from '@/lib/db';
import type { SubmissionChannel, SubmissionRecord, SubmissionStatus } from '@/lib/db';

export type { SubmissionChannel, SubmissionRecord, SubmissionStatus };

export function makeServerReceiptId(formId: string): string {
  const tag = formId.replace(/[^a-z]/gi, '').slice(0, 4).toUpperCase() || 'FORM';
  const random = randomBytes(4).toString('hex').toUpperCase();
  return `SRV-${tag}-${random}`;
}

/** Idempotent über clientReceiptId: erneutes Senden aktualisiert Status/Daten. */
export function persistSubmission(
  input: Omit<SubmissionRecord, 'serverReceiptId' | 'persistedAt'>
): Promise<SubmissionRecord> {
  return getDataStore().upsertSubmission({
    ...input,
    serverReceiptId: makeServerReceiptId(input.formId)
  });
}

export function listSubmissions(opts?: { limit?: number; buyerId?: string }): Promise<SubmissionRecord[]> {
  return getDataStore().listSubmissions({ limit: opts?.limit ?? 50, buyerId: opts?.buyerId });
}

export function clearAllSubmissions(): Promise<void> {
  return getDataStore().clearSubmissions();
}
