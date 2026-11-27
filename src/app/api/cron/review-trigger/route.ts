import { NextResponse } from 'next/server';
import { runReviewTrigger } from '@/lib/reputation/runner';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Täglicher Lauf des Bewertungs-Triggers (vercel.json → crons).
 * Vercel sendet automatisch `Authorization: Bearer $CRON_SECRET`.
 * Ohne CRON_SECRET ist der Endpunkt gesperrt.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: 'not_configured' }, { status: 503 });
  if (request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const startedAt = new Date();
  const results = await runReviewTrigger(startedAt);
  const summary = results.reduce<Record<string, number>>((acc, r) => {
    acc[r.outcome] = (acc[r.outcome] ?? 0) + 1;
    return acc;
  }, {});
  console.log(`[cron:review-trigger] ${JSON.stringify(summary)}`);
  return NextResponse.json({ ok: true, startedAt: startedAt.toISOString(), summary, results });
}
