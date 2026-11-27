import { randomBytes } from 'node:crypto';
import { getDataStore } from '@/lib/db';
import type { FormReport, ReportReason, ReportStatus, ReportedBy } from '@/lib/db';

/**
 * Mitkurations-Loop (Konzept-Briefing v1.1, §5.6):
 *   Meldung → Status 'under_review' (Formular bleibt nutzbar mit Warnsymbol)
 *   → Backoffice prüft binnen 48 h
 *   → bestätigt: 1 Punkt für den Makler · zurückgewiesen: kein Punkt, keine Strafe
 */

export type { FormReport, ReportReason, ReportStatus, ReportedBy };

export const REPORT_REASONS: Record<ReportReason, string> = {
  link_broken: 'Link funktioniert nicht mehr',
  form_changed: 'Neue Formular-Version im Umlauf',
  wrong_info: 'Kosten / Fristen / Angaben falsch',
  office_moved: 'Behörde umgezogen / andere Zuständigkeit',
  other: 'Sonstiges'
};

export const POINTS_PER_CONFIRMED_REPORT = 1;
export const REVIEW_SLA_HOURS = 48;

export function isReportReason(v: unknown): v is ReportReason {
  return typeof v === 'string' && v in REPORT_REASONS;
}

export function createReport(input: Omit<Parameters<ReturnType<typeof getDataStore>['createReport']>[0], 'id'>) {
  return getDataStore().createReport({
    ...input,
    id: `KUR-${randomBytes(3).toString('hex').toUpperCase()}`
  });
}

export function resolveReport(id: string, decision: 'confirmed' | 'rejected', note?: string) {
  return getDataStore().resolveReport(
    id,
    decision,
    decision === 'confirmed' ? POINTS_PER_CONFIRMED_REPORT : 0,
    note
  );
}

export function listReports(filter?: { formId?: string; brokerId?: string; status?: ReportStatus }) {
  return getDataStore().listReports(filter);
}

/** Formulare mit mindestens einer offenen Meldung → Anzeige-Status 'under_review'. */
export async function formsUnderReview(): Promise<Set<string>> {
  return new Set((await listReports({ status: 'under_review' })).map(r => r.formId));
}

export async function confirmedPointsFor(brokerId: string): Promise<number> {
  return (await listReports({ brokerId, status: 'confirmed' })).reduce((s, r) => s + r.points, 0);
}

export function clearReports() {
  return getDataStore().clearReports();
}
