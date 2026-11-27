import { randomBytes } from 'node:crypto';

/**
 * Mitkurations-Loop (Konzept-Briefing v1.1, §5.6):
 *   Makler meldet veraltetes Formular → Status 'under_review' (bleibt nutzbar mit Warnsymbol)
 *   → Backoffice prüft binnen 48 h
 *   → bestätigt: Formular aktualisiert, 1 Punkt für den Makler
 *   → zurückgewiesen: zurück auf 'active', kein Punkt, keine Strafe
 *
 * MVP: In-Memory (globalThis). Ziel-Schema: Tabelle `form_reports`.
 */

export type ReportReason =
  | 'link_broken'
  | 'form_changed'
  | 'wrong_info'
  | 'office_moved'
  | 'other';

export type ReportStatus = 'under_review' | 'confirmed' | 'rejected';

export const REPORT_REASONS: Record<ReportReason, string> = {
  link_broken: 'Link funktioniert nicht mehr',
  form_changed: 'Neue Formular-Version im Umlauf',
  wrong_info: 'Kosten / Fristen / Angaben falsch',
  office_moved: 'Behörde umgezogen / andere Zuständigkeit',
  other: 'Sonstiges'
};

export const POINTS_PER_CONFIRMED_REPORT = 1;
export const REVIEW_SLA_HOURS = 48;

export type ReportedBy = 'broker' | 'buyer';

export interface FormReport {
  id: string;
  formId: string;
  /** Makler, dem die Meldung (und ein ggf. vergebener Punkt) zugerechnet wird. */
  brokerId: string;
  /** Käufer-Hinweise laufen über den betreuenden Makler in die Kuration. */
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

interface Store {
  list: FormReport[];
}

function getStore(): Store {
  const g = globalThis as unknown as { __pacFormReports?: Store };
  if (!g.__pacFormReports) g.__pacFormReports = { list: [] };
  return g.__pacFormReports;
}

export function isReportReason(v: unknown): v is ReportReason {
  return typeof v === 'string' && v in REPORT_REASONS;
}

export function createReport(input: {
  formId: string;
  brokerId: string;
  reportedBy: ReportedBy;
  reporterName: string;
  reason: ReportReason;
  note: string;
}): { report: FormReport; duplicate: boolean } {
  const store = getStore();
  // Ein offener Report pro Formular & Makler genügt – Doppelmeldungen werden zusammengeführt.
  const existing = store.list.find(
    r => r.formId === input.formId && r.brokerId === input.brokerId && r.status === 'under_review'
  );
  if (existing) return { report: existing, duplicate: true };

  const report: FormReport = {
    ...input,
    id: `KUR-${randomBytes(3).toString('hex').toUpperCase()}`,
    status: 'under_review',
    points: 0,
    createdAt: new Date().toISOString()
  };
  store.list.unshift(report);
  return { report, duplicate: false };
}

export function resolveReport(
  id: string,
  decision: 'confirmed' | 'rejected',
  resolutionNote?: string
): FormReport | undefined {
  const report = getStore().list.find(r => r.id === id);
  if (!report || report.status !== 'under_review') return report;
  report.status = decision;
  report.points = decision === 'confirmed' ? POINTS_PER_CONFIRMED_REPORT : 0;
  report.resolutionNote = resolutionNote;
  report.resolvedAt = new Date().toISOString();
  return report;
}

export function listReports(filter?: {
  formId?: string;
  brokerId?: string;
  status?: ReportStatus;
}): FormReport[] {
  return getStore().list.filter(
    r =>
      (!filter?.formId || r.formId === filter.formId) &&
      (!filter?.brokerId || r.brokerId === filter.brokerId) &&
      (!filter?.status || r.status === filter.status)
  );
}

/** Formulare mit mindestens einer offenen Meldung → Anzeige-Status 'under_review'. */
export function formsUnderReview(): Set<string> {
  return new Set(listReports({ status: 'under_review' }).map(r => r.formId));
}

export function confirmedPointsFor(brokerId: string): number {
  return listReports({ brokerId, status: 'confirmed' }).reduce((s, r) => s + r.points, 0);
}

export function clearReports() {
  getStore().list = [];
}
