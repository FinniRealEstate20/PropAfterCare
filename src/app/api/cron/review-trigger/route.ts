import { NextResponse } from 'next/server';

import { isSupabaseConfigured } from '@/lib/demoMode';
import { runRealReviewTrigger } from '@/lib/reputation/service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Täglicher Lauf des Bewertungs-Triggers (vercel.json → crons).
 * Vercel sendet `Authorization: Bearer $CRON_SECRET`.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: 'cron_not_configured' }, { status: 500 });
  if (request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ ok: true, skipped: 'supabase_not_configured', summary: {}, results: [] });
  }
  const startedAt = new Date();
  const results = await runRealReviewTrigger(startedAt);
  const summary = results.reduce<Record<string, number>>((acc, r) => {
    acc[r.outcome] = (acc[r.outcome] ?? 0) + 1;
    return acc;
  }, {});
  console.log(`[cron:review-trigger] ${JSON.stringify(summary)}`);
  return NextResponse.json({ ok: true, startedAt: startedAt.toISOString(), summary, results });
}
