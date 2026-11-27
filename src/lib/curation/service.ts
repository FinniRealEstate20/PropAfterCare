import { randomBytes } from 'node:crypto';

import { getDemoStore } from '@/lib/demoStore';
import { mockBroker, topCurators } from '@/lib/mockData';
import { createSupabaseServiceClient } from '@/lib/supabase/service';

/**
 * Mitkuration (Konzept-Briefing v1.1, §5.6):
 *   Meldung → Status 'under_review' (Formular bleibt nutzbar mit Warnhinweis)
 *   → Backoffice prüft binnen 48 h
 *   → bestätigt: 1 Punkt für die Makler-Org · zurückgewiesen: kein Punkt, keine Strafe
 *
 * Echte Nutzer: Tabelle form_reports (Supabase). Demo: Demo-Speicher.
 * Die Mandanten-Zuordnung kommt immer aus der Sitzung, nie aus dem Request.
 */

export type ReportReason = 'link_broken' | 'form_changed' | 'wrong_info' | 'office_moved' | 'other';
export type ReportStatus = 'under_review' | 'confirmed' | 'rejected';
export type ReportedBy = 'broker' | 'buyer';

export const REPORT_REASONS: Record<ReportReason, string> = {
  link_broken: 'Link funktioniert nicht mehr',
  form_changed: 'Neue Formular-Version im Umlauf',
  wrong_info: 'Kosten / Fristen / Angaben falsch',
  office_moved: 'Behörde umgezogen / andere Zuständigkeit',
  other: 'Sonstiges'
};
export const POINTS_PER_CONFIRMED_REPORT = 1;

export interface FormReportDTO {
  id: string;
  formId: string;
  orgId: string;
  reportedBy: ReportedBy;
  reporterName: string;
  reason: ReportReason;
  note: string;
  status: ReportStatus;
  points: number;
  resolutionNote?: string;
  createdAt: string;
  resolvedAt?: string;
  /** Nur im Backoffice gesetzt (Org-Name für die Zuordnung). */
  orgName?: string;
  demo?: boolean;
}

export function isReportReason(v: unknown): v is ReportReason {
  return typeof v === 'string' && v in REPORT_REASONS;
}

const newPublicId = () => `KUR-${randomBytes(3).toString('hex').toUpperCase()}`;

interface ReportRow {
  public_id: string;
  form_id: string;
  org_id: string;
  reported_by: ReportedBy;
  reporter_name: string;
  reason: ReportReason;
  note: string;
  status: ReportStatus;
  points: number;
  resolution_note: string | null;
  created_at: string;
  resolved_at: string | null;
  orgs?: { name: string } | null;
}
const SELECT = 'public_id, form_id, org_id, reported_by, reporter_name, reason, note, status, points, resolution_note, created_at, resolved_at';

const rowToDTO = (r: ReportRow): FormReportDTO => ({
  id: r.public_id,
  formId: r.form_id,
  orgId: r.org_id,
  reportedBy: r.reported_by,
  reporterName: r.reporter_name,
  reason: r.reason,
  note: r.note,
  status: r.status,
  points: r.points,
  resolutionNote: r.resolution_note ?? undefined,
  createdAt: r.created_at,
  resolvedAt: r.resolved_at ?? undefined,
  orgName: r.orgs?.name
});

function quarterStart(now = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear(), Math.floor(now.getUTCMonth() / 3) * 3, 1)).toISOString();
}

// ── Echte Nutzer ──────────────────────────────────────────────────────────

export async function createRealReport(input: {
  orgId: string;
  userId: string;
  reportedBy: ReportedBy;
  reporterName: string;
  formId: string;
  reason: ReportReason;
  note: string;
}): Promise<{ report: FormReportDTO; duplicate: boolean }> {
  const db = createSupabaseServiceClient();
  const open = await db
    .from('form_reports')
    .select(SELECT)
    .eq('form_id', input.formId)
    .eq('org_id', input.orgId)
    .eq('status', 'under_review')
    .limit(1)
    .maybeSingle<ReportRow>();
  if (open.data) return { report: rowToDTO(open.data), duplicate: true };
  const { data, error } = await db
    .from('form_reports')
    .insert({
      public_id: newPublicId(),
      org_id: input.orgId,
      reporter_user_id: input.userId,
      reported_by: input.reportedBy,
      reporter_name: input.reporterName,
      form_id: input.formId,
      reason: input.reason,
      note: input.note
    })
    .select(SELECT)
    .single<ReportRow>();
  if (error) {
    const again = await db.from('form_reports').select(SELECT).eq('form_id', input.formId).eq('org_id', input.orgId).eq('status', 'under_review').limit(1).maybeSingle<ReportRow>();
    if (again.data) return { report: rowToDTO(again.data), duplicate: true };
    throw new Error(`form_reports: ${error.message}`);
  }
  return { report: rowToDTO(data), duplicate: false };
}

export async function listRealReports(filter: { orgId?: string; status?: ReportStatus; formId?: string }): Promise<FormReportDTO[]> {
  const db = createSupabaseServiceClient();
  let q = db.from('form_reports').select(`${SELECT}, orgs(name)`).order('created_at', { ascending: false }).limit(500);
  if (filter.orgId) q = q.eq('org_id', filter.orgId);
  if (filter.status) q = q.eq('status', filter.status);
  if (filter.formId) q = q.eq('form_id', filter.formId);
  const { data, error } = await q;
  if (error) throw new Error(`form_reports: ${error.message}`);
  return ((data ?? []) as unknown as ReportRow[]).map(rowToDTO);
}

async function resolveReal(id: string, decision: 'confirmed' | 'rejected', note?: string): Promise<FormReportDTO | undefined> {
  const db = createSupabaseServiceClient();
  await db
    .from('form_reports')
    .update({
      status: decision,
      points: decision === 'confirmed' ? POINTS_PER_CONFIRMED_REPORT : 0,
      resolution_note: note ?? null,
      resolved_at: new Date().toISOString()
    })
    .eq('public_id', id)
    .eq('status', 'under_review');
  const { data } = await db.from('form_reports').select(SELECT).eq('public_id', id).maybeSingle<ReportRow>();
  return data ? rowToDTO(data) : undefined;
}

/** Quartalspunkte aller Orgs (bestätigte Meldungen seit Quartalsbeginn). */
async function realQuarterPoints(): Promise<Map<string, { name: string; points: number }>> {
  const db = createSupabaseServiceClient();
  const { data } = await db
    .from('form_reports')
    .select('org_id, points, orgs(name)')
    .eq('status', 'confirmed')
    .gte('resolved_at', quarterStart());
  const map = new Map<string, { name: string; points: number }>();
  for (const r of (data ?? []) as unknown as { org_id: string; points: number; orgs: { name: string } | null }[]) {
    const cur = map.get(r.org_id) ?? { name: r.orgs?.name ?? 'Makler', points: 0 };
    cur.points += r.points;
    map.set(r.org_id, cur);
  }
  return map;
}

// ── Demo ──────────────────────────────────────────────────────────────────

const demoToDTO = (r: Awaited<ReturnType<ReturnType<typeof getDemoStore>['listReports']>>[number]): FormReportDTO => ({
  id: r.id,
  formId: r.formId,
  orgId: r.brokerId,
  reportedBy: r.reportedBy,
  reporterName: r.reporterName,
  reason: r.reason,
  note: r.note,
  status: r.status,
  points: r.points,
  resolutionNote: r.resolutionNote,
  createdAt: r.createdAt,
  resolvedAt: r.resolvedAt,
  orgName: `${mockBroker.company} (Demo)`,
  demo: true
});

export async function createDemoReport(input: { reportedBy: ReportedBy; reporterName: string; formId: string; reason: ReportReason; note: string }) {
  const { report, duplicate } = await getDemoStore().createReport({
    id: newPublicId(),
    brokerId: mockBroker.id,
    formId: input.formId,
    reportedBy: input.reportedBy,
    reporterName: input.reporterName,
    reason: input.reason,
    note: input.note
  });
  return { report: demoToDTO(report), duplicate };
}

export async function listDemoReports(filter?: { status?: ReportStatus; formId?: string }): Promise<FormReportDTO[]> {
  return (await getDemoStore().listReports({ brokerId: mockBroker.id, ...filter })).map(demoToDTO);
}

// ── Gemeinsam ─────────────────────────────────────────────────────────────

/** Backoffice-Entscheidung; ID-Präfix ist bei beiden Quellen gleich, daher erst Demo, dann echt. */
export async function resolveReport(id: string, decision: 'confirmed' | 'rejected', note: string | undefined, opts: { real: boolean }) {
  const demo = await getDemoStore().listReports();
  if (demo.some(r => r.id === id)) {
    const r = await getDemoStore().resolveReport(id, decision, decision === 'confirmed' ? POINTS_PER_CONFIRMED_REPORT : 0, note);
    return r ? demoToDTO(r) : undefined;
  }
  return opts.real ? resolveReal(id, decision, note) : undefined;
}

/** Alle Meldungen für das Backoffice (Demo + echte, falls Supabase konfiguriert). */
export async function listAllReports(opts: { real: boolean }): Promise<FormReportDTO[]> {
  const demo = await listDemoReports();
  const real = opts.real ? await listRealReports({}).catch(() => []) : [];
  return [...real, ...demo].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export interface CuratorStanding {
  quarterPoints: number;
  totalConfirmed: number;
  leaderboard: { rank: number; name: string; company: string; points: number; you: boolean }[];
  yourRank?: number;
}

/** Punkte und Bestenliste für das Kuratoren-Cockpit. */
export async function curatorStanding(opts: { orgId?: string; orgName?: string }): Promise<CuratorStanding> {
  if (opts.orgId) {
    const points = await realQuarterPoints();
    const all = await listRealReports({ orgId: opts.orgId, status: 'confirmed' });
    const entries = [...points.entries()].map(([orgId, v]) => ({ name: v.name, company: v.name, points: v.points, you: orgId === opts.orgId }));
    if (!entries.some(e => e.you)) entries.push({ name: opts.orgName ?? 'Dein Büro', company: opts.orgName ?? '', points: 0, you: true });
    const leaderboard = entries.sort((a, b) => b.points - a.points).map((e, i) => ({ ...e, rank: i + 1 }));
    return {
      quarterPoints: points.get(opts.orgId)?.points ?? 0,
      totalConfirmed: all.reduce((s, r) => s + r.points, 0),
      leaderboard: leaderboard.slice(0, 5),
      yourRank: leaderboard.find(e => e.you)?.rank
    };
  }
  // Demo: Mock-Startwert + bestätigte Demo-Meldungen dieses Quartals
  const confirmed = await listDemoReports({ status: 'confirmed' });
  const since = quarterStart();
  const quarterLive = confirmed.filter(r => (r.resolvedAt ?? '') >= since).reduce((s, r) => s + r.points, 0);
  const quarterPoints = mockBroker.curatorPoints.currentQuarter + quarterLive;
  const leaderboard = topCurators
    .map(c => ({ ...c, points: c.name === mockBroker.name ? quarterPoints : c.points, you: c.name === mockBroker.name }))
    .sort((a, b) => b.points - a.points)
    .map((c, i) => ({ ...c, rank: i + 1 }));
  return {
    quarterPoints,
    totalConfirmed: mockBroker.curatorPoints.totalConfirmed + confirmed.reduce((s, r) => s + r.points, 0),
    leaderboard,
    yourRank: leaderboard.find(c => c.you)?.rank
  };
}

/** Formulare mit offener Meldung (Hinweis „In Prüfung“): echte Nutzer sehen nur ihre Org, Demo-Besucher die Demo. */
export async function formsUnderReview(opts: { orgId?: string }): Promise<Set<string>> {
  if (opts.orgId) {
    const real = await listRealReports({ orgId: opts.orgId, status: 'under_review' }).catch(() => []);
    return new Set(real.map(r => r.formId));
  }
  return new Set((await listDemoReports({ status: 'under_review' })).map(r => r.formId));
}
