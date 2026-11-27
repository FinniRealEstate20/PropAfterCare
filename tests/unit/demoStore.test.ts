import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDocumentStore } from '@/lib/demoStore/documentStore';

let dir: string;
let file: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'pac-store-'));
  file = path.join(dir, 'store.json');
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const submission = (status: 'submitted' | 'confirmed' = 'submitted') => ({
  formId: 'gez',
  channel: 'inhouse' as const,
  status,
  clientReceiptId: 'C-1',
  serverReceiptId: `SRV-GEZ-${status}`,
  data: { a: 'b' },
  buyer: { id: 'julia-m' },
  submittedAt: '2026-11-27T10:00:00.000Z'
});

describe('documentStore', () => {
  it('überlebt einen Neustart (neue Instanz liest die Datei)', async () => {
    const a = createDocumentStore(file);
    await a.setMilestoneStatus('julia-m', 'uebergabe', 'done');
    await a.markChatUsed('julia-m');
    const b = createDocumentStore(file);
    expect((await b.getMilestoneStates('julia-m')).uebergabe.status).toBe('done');
    expect(Object.keys(await b.getChatUsage())).toEqual(['julia-m']);
    expect(JSON.parse(readFileSync(file, 'utf8')).version).toBe(1);
  });

  it('behält doneAt bei erneutem "done" und löscht es bei "open"', async () => {
    const s = createDocumentStore(file);
    const first = await s.setMilestoneStatus('julia-m', 'uebergabe', 'done');
    await new Promise(r => setTimeout(r, 5));
    const again = await s.setMilestoneStatus('julia-m', 'uebergabe', 'done');
    expect(again.doneAt).toBe(first.doneAt);
    const open = await s.setMilestoneStatus('julia-m', 'uebergabe', 'open');
    expect(open.doneAt).toBeNull();
  });

  it('Einreichungen sind idempotent über clientReceiptId', async () => {
    const s = createDocumentStore(file);
    const one = await s.upsertSubmission(submission());
    const two = await s.upsertSubmission(submission('confirmed'));
    expect(two.serverReceiptId).toBe(one.serverReceiptId);
    expect(two.status).toBe('confirmed');
    expect(await s.listSubmissions({ limit: 10 })).toHaveLength(1);
  });

  it('führt Doppelmeldungen zusammen und vergibt Punkte nur einmal', async () => {
    const s = createDocumentStore(file);
    const base = { formId: 'gez', brokerId: 'thomas-k', reportedBy: 'broker' as const, reporterName: 'T', reason: 'other' as const, note: '' };
    const a = await s.createReport({ ...base, id: 'KUR-A' });
    const b = await s.createReport({ ...base, id: 'KUR-B' });
    expect(b.duplicate).toBe(true);
    expect(b.report.id).toBe(a.report.id);
    await s.resolveReport('KUR-A', 'confirmed', 1);
    const again = await s.resolveReport('KUR-A', 'rejected', 0);
    expect(again?.status).toBe('confirmed'); // Entscheidung ist endgültig
    expect((await s.listReports({ status: 'confirmed' }))[0].points).toBe(1);
    // Nach Entscheidung ist eine neue Meldung wieder möglich
    expect((await s.createReport({ ...base, id: 'KUR-C' })).duplicate).toBe(false);
  });

  it('findet nur erfolgreiche Bewertungsanfragen als aktiv', async () => {
    const s = createDocumentStore(null);
    const rec = { buyerId: 'julia-m', brokerId: 'thomas-k', to: 'x', subject: 'y', source: 'cron' as const, conditionsSnapshot: { doneCount: 5, movedInAt: null, aiChatUsed: true }, createdAt: new Date().toISOString() };
    await s.insertReviewRequest({ ...rec, id: 'REV-1', delivery: 'failed' });
    expect(await s.findActiveReviewRequest('julia-m')).toBeUndefined();
    await s.insertReviewRequest({ ...rec, id: 'REV-2', delivery: 'preview' });
    expect((await s.findActiveReviewRequest('julia-m'))?.id).toBe('REV-2');
  });

  it('verliert bei parallelen Schreibzugriffen nichts', async () => {
    const s = createDocumentStore(file);
    await Promise.all(
      ['auflassung', 'faelligkeit', 'kaufpreis', 'grunderwerb', 'uebergabe'].map(id => s.setMilestoneStatus('julia-m', id, 'done'))
    );
    const reloaded = createDocumentStore(file);
    expect(Object.keys(await reloaded.getMilestoneStates('julia-m'))).toHaveLength(5);
  });
});
