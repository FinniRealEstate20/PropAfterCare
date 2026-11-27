import { NextResponse } from 'next/server';

import { isBackofficeRequest } from '@/lib/auth/backoffice';
import { sessionDisplay } from '@/lib/auth/displayName';
import { getSession } from '@/lib/auth/getUser';
import { getActiveBuyer } from '@/lib/activeBuyer';
import {
  REPORT_REASONS,
  createDemoReport,
  createRealReport,
  curatorStanding,
  isReportReason,
  listAllReports,
  listDemoReports,
  listRealReports,
  resolveReport
} from '@/lib/curation/service';
import { DEMO_DISABLED_RESPONSE, isDemoMode, isSupabaseConfigured } from '@/lib/demoMode';
import { getDemoStore } from '@/lib/demoStore';
import { getForm } from '@/lib/documents';
import { mockBroker } from '@/lib/mockData';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET ?scope=backoffice → alle Meldungen (Backoffice-Sitzung nötig)
 * GET                   → eigene Org (eingeloggt) bzw. Demo-Meldungen
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  if (url.searchParams.get('scope') === 'backoffice') {
    if (!(await isBackofficeRequest(request))) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
    return NextResponse.json({ items: await listAllReports({ real: isSupabaseConfigured() }), reasons: REPORT_REASONS });
  }
  const session = await getSession();
  if (session?.orgId && (session.role === 'broker' || session.role === 'buyer')) {
    const items = await listRealReports({ orgId: session.orgId });
    const standing = session.role === 'broker' ? await curatorStanding({ orgId: session.orgId }) : undefined;
    return NextResponse.json({ mode: 'real', items, standing, reasons: REPORT_REASONS });
  }
  return NextResponse.json({ mode: 'demo', items: await listDemoReports(), standing: await curatorStanding({}), reasons: REPORT_REASONS });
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
  if (!isReportReason(body.reason)) return NextResponse.json({ error: 'invalid_reason' }, { status: 400 });
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 500) : '';

  // Identität und Org ausschließlich aus der Sitzung
  const session = await getSession();
  if (session?.orgId && (session.role === 'broker' || session.role === 'buyer')) {
    const { name } = await sessionDisplay(session);
    const result = await createRealReport({
      orgId: session.orgId,
      userId: session.userId,
      reportedBy: session.role,
      reporterName: name,
      formId: body.formId,
      reason: body.reason,
      note
    });
    return NextResponse.json({ ok: true, ...result });
  }
  const reportedBy = body.reportedBy === 'buyer' ? 'buyer' : 'broker';
  const reporterName = reportedBy === 'buyer' ? `${(await getActiveBuyer()).name} (Käufer:in, Demo)` : `${mockBroker.name} (Demo)`;
  const result = await createDemoReport({ reportedBy, reporterName, formId: body.formId, reason: body.reason, note });
  return NextResponse.json({ ok: true, ...result });
}

export async function PATCH(request: Request) {
  if (!(await isBackofficeRequest(request))) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { id?: string; decision?: string; note?: string } | null;
  if (!body || typeof body.id !== 'string') return NextResponse.json({ error: 'missing_id' }, { status: 400 });
  if (body.decision !== 'confirmed' && body.decision !== 'rejected') {
    return NextResponse.json({ error: 'invalid_decision' }, { status: 400 });
  }
  const report = await resolveReport(
    body.id,
    body.decision,
    typeof body.note === 'string' ? body.note.trim().slice(0, 500) : undefined,
    { real: isSupabaseConfigured() }
  );
  if (!report) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  return NextResponse.json({ ok: true, report });
}

export async function DELETE() {
  if (!isDemoMode()) return NextResponse.json(DEMO_DISABLED_RESPONSE, { status: 403 });
  await getDemoStore().clearReports();
  return NextResponse.json({ ok: true });
}
