import { NextResponse } from 'next/server';
import { getForm } from '@/lib/documents';
import { getActiveBuyer } from '@/lib/activeBuyer';
import { mockBroker } from '@/lib/mockData';
import { isBackofficeRequest } from '@/lib/auth/backoffice';
import { DEMO_DISABLED_RESPONSE, isDemoMode } from '@/lib/demoMode';
import {
  REPORT_REASONS,
  clearReports,
  confirmedPointsFor,
  createReport,
  isReportReason,
  listReports,
  resolveReport,
  type ReportStatus
} from '@/lib/curation/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const STATUSES: ReportStatus[] = ['under_review', 'confirmed', 'rejected'];

export async function GET(request: Request) {
  const url = new URL(request.url);
  const formId = url.searchParams.get('formId') ?? undefined;
  const brokerId = url.searchParams.get('brokerId') ?? undefined;
  const statusParam = url.searchParams.get('status');
  const status = STATUSES.includes(statusParam as ReportStatus)
    ? (statusParam as ReportStatus)
    : undefined;
  const items = await listReports({ formId, brokerId, status });
  return NextResponse.json({
    count: items.length,
    items,
    reasons: REPORT_REASONS,
    points: brokerId ? await confirmedPointsFor(brokerId) : undefined
  });
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    formId?: string;
    reason?: string;
    note?: string;
    reportedBy?: string;
  } | null;
  if (!body || typeof body.formId !== 'string' || !getForm(body.formId)) {
    return NextResponse.json({ error: 'unknown_form' }, { status: 400 });
  }
  if (!isReportReason(body.reason)) {
    return NextResponse.json({ error: 'invalid_reason' }, { status: 400 });
  }
  // MVP ohne Auth: Identität aus Demo-Kontext. Mit Supabase → aus der Session ableiten.
  const reportedBy = body.reportedBy === 'buyer' ? 'buyer' : 'broker';
  const reporterName =
    reportedBy === 'buyer' ? `${(await getActiveBuyer()).name} (Käufer:in)` : mockBroker.name;
  const { report, duplicate } = await createReport({
    formId: body.formId,
    brokerId: mockBroker.id,
    reportedBy,
    reporterName,
    reason: body.reason,
    note: typeof body.note === 'string' ? body.note.trim().slice(0, 500) : ''
  });
  console.log(`[form-reports] ${report.id} ${report.formId} ${report.reason}${duplicate ? ' (dup)' : ''}`);
  return NextResponse.json({ ok: true, duplicate, report });
}

export async function PATCH(request: Request) {
  // Entscheidungen trifft ausschließlich das Backoffice.
  if (!(await isBackofficeRequest(request))) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const body = (await request.json().catch(() => null)) as {
    id?: string;
    decision?: string;
    note?: string;
  } | null;
  if (!body || typeof body.id !== 'string') {
    return NextResponse.json({ error: 'missing_id' }, { status: 400 });
  }
  if (body.decision !== 'confirmed' && body.decision !== 'rejected') {
    return NextResponse.json({ error: 'invalid_decision' }, { status: 400 });
  }
  const report = await resolveReport(
    body.id,
    body.decision,
    typeof body.note === 'string' ? body.note.trim().slice(0, 500) : undefined
  );
  if (!report) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  return NextResponse.json({ ok: true, report });
}

export async function DELETE() {
  if (!isDemoMode()) return NextResponse.json(DEMO_DISABLED_RESPONSE, { status: 403 });
  await clearReports();
  return NextResponse.json({ ok: true });
}
