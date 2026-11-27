/**
 * Persistenz-Vertrag für alle server-seitigen Daten.
 * Implementierungen: Datei (JSON, Standard) · Postgres/Supabase (DATABASE_URL) · Speicher (Fallback).
 * Alle IDs nach außen sind Slugs/öffentliche IDs (z. B. 'julia-m', 'KUR-1A2B3C'),
 * nie interne Datenbank-UUIDs.
 */
import type { MilestoneStatus } from '@/types';

export type StoreKind = 'file' | 'postgres' | 'memory';

// ── Meilensteine ──
export interface MilestoneState {
  status: MilestoneStatus;
  doneAt: string | null;
  updatedAt: string;
}
export type MilestoneStateMap = Record<string, MilestoneState>;

// ── Einreichungen ──
export type SubmissionChannel = 'inhouse' | 'external_link' | 'communal_pdf';
export type SubmissionStatus = 'draft' | 'submitted' | 'confirmed' | 'failed';

export interface SubmissionRecord {
  formId: string;
  channel: SubmissionChannel;
  status: SubmissionStatus;
  clientReceiptId: string;
  serverReceiptId: string;
  source?: string;
  data: Record<string, string>;
  buyer?: { id?: string; email?: string };
  submittedAt: string;
  persistedAt: string;
}
export type SubmissionInput = Omit<SubmissionRecord, 'serverReceiptId' | 'persistedAt'> & {
  serverReceiptId: string;
};

// ── Bewertungsanfragen ──
export type MailDeliveryMode = 'sent' | 'preview' | 'failed';
export type ReviewTriggerSource = 'cockpit' | 'cron';

export interface ReviewRequestRecord {
  id: string;
  buyerId: string;
  brokerId: string;
  to: string;
  subject: string;
  delivery: MailDeliveryMode;
  source: ReviewTriggerSource;
  providerId?: string;
  error?: string;
  conditionsSnapshot: { doneCount: number; movedInAt: string | null; aiChatUsed: boolean };
  createdAt: string;
}

// ── Mitkuration ──
export type ReportReason = 'link_broken' | 'form_changed' | 'wrong_info' | 'office_moved' | 'other';
export type ReportStatus = 'under_review' | 'confirmed' | 'rejected';
export type ReportedBy = 'broker' | 'buyer';

export interface FormReport {
  id: string;
  formId: string;
  brokerId: string;
  reportedBy: ReportedBy;
  reporterName: string;
  reason: ReportReason;
  note: string;
  status: ReportStatus;
  points: number;
  resolutionNote?: string;
  createdAt: string;
  resolvedAt?: string;
}
export type FormReportInput = Pick<
  FormReport,
  'id' | 'formId' | 'brokerId' | 'reportedBy' | 'reporterName' | 'reason' | 'note'
>;

export interface DataStore {
  kind: StoreKind;

  getMilestoneStates(buyerId: string): Promise<MilestoneStateMap>;
  getAllMilestoneStates(): Promise<Record<string, MilestoneStateMap>>;
  setMilestoneStatus(buyerId: string, milestoneId: string, status: MilestoneStatus): Promise<MilestoneState>;
  resetMilestones(buyerId?: string): Promise<void>;

  markChatUsed(buyerId: string): Promise<void>;
  getChatUsage(): Promise<Record<string, string>>;

  /** Idempotent über clientReceiptId (pro Käufer). */
  upsertSubmission(input: SubmissionInput): Promise<SubmissionRecord>;
  listSubmissions(opts: { limit: number; buyerId?: string }): Promise<SubmissionRecord[]>;
  clearSubmissions(): Promise<void>;

  findActiveReviewRequest(buyerId: string): Promise<ReviewRequestRecord | undefined>;
  insertReviewRequest(record: ReviewRequestRecord): Promise<ReviewRequestRecord>;
  listReviewRequests(brokerId?: string): Promise<ReviewRequestRecord[]>;
  clearReviewRequests(): Promise<void>;

  /** Gibt bei bereits offener Meldung (gleiches Formular + Makler) diese zurück. */
  createReport(input: FormReportInput): Promise<{ report: FormReport; duplicate: boolean }>;
  resolveReport(id: string, decision: 'confirmed' | 'rejected', points: number, note?: string): Promise<FormReport | undefined>;
  listReports(filter?: { formId?: string; brokerId?: string; status?: ReportStatus }): Promise<FormReport[]>;
  clearReports(): Promise<void>;
}
