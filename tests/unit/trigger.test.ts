import { describe, expect, it } from 'vitest';
import { evaluateReviewTrigger } from '@/lib/reputation/trigger';
import { buildTriggerState } from '@/lib/reputation/state';
import { mockBuyers } from '@/lib/mockData';
import type { MilestoneId, MilestoneStatus } from '@/types';

const DAY = 86_400_000;
const NOW = new Date('2026-11-27T12:00:00.000Z');
const ms = (done: number, moveInDone = true) => {
  const ids: MilestoneId[] = ['auflassung', 'faelligkeit', 'kaufpreis', 'grunderwerb', 'wohngebaeude', 'handwerker', 'versorger', 'ummeldung'];
  const list = ids.map((id, i) => ({ id, status: (i < done ? 'done' : 'open') as MilestoneStatus }));
  list.push({ id: 'uebergabe', status: moveInDone ? 'done' : 'open' });
  return list;
};
const ago = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString();

describe('evaluateReviewTrigger', () => {
  it('ist berechtigt, wenn alle drei Bedingungen erfüllt sind', () => {
    const r = evaluateReviewTrigger({ milestones: ms(4), movedInAt: ago(8), aiChatUsed: true, now: NOW });
    expect(r.eligible).toBe(true);
    expect(r.doneCount).toBe(5);
    expect(r.conditions.every(c => c.met)).toBe(true);
  });

  it('greift genau ab Tag 7, nicht vorher', () => {
    const before = evaluateReviewTrigger({ milestones: ms(5), movedInAt: new Date(NOW.getTime() - 7 * DAY + 1000).toISOString(), aiChatUsed: true, now: NOW });
    const exact = evaluateReviewTrigger({ milestones: ms(5), movedInAt: ago(7), aiChatUsed: true, now: NOW });
    expect(before.eligible).toBe(false);
    expect(before.daysUntilEligible).toBe(1);
    expect(exact.eligible).toBe(true);
  });

  it('verlangt mindestens 5 erledigte Meilensteine (Übergabe zählt mit)', () => {
    const r = evaluateReviewTrigger({ milestones: ms(3), movedInAt: ago(30), aiChatUsed: true, now: NOW });
    expect(r.doneCount).toBe(4);
    expect(r.eligible).toBe(false);
    expect(r.conditions.find(c => c.key === 'milestones')?.met).toBe(false);
  });

  it('verlangt KI-Chat-Nutzung', () => {
    const r = evaluateReviewTrigger({ milestones: ms(8), movedInAt: ago(30), aiChatUsed: false, now: NOW });
    expect(r.eligible).toBe(false);
    expect(r.conditions.find(c => c.key === 'chat')?.met).toBe(false);
  });

  it('ist nicht berechtigt ohne abgehakte Übergabe, selbst mit Zeitstempel', () => {
    const r = evaluateReviewTrigger({ milestones: ms(8, false), movedInAt: ago(30), aiChatUsed: true, now: NOW });
    expect(r.eligible).toBe(false);
    expect(r.conditions[0].detail).toMatch(/nicht abgehakt/);
  });

  it('behandelt fehlenden oder ungültigen Einzugszeitpunkt als nicht erfüllt', () => {
    for (const movedInAt of [null, undefined, 'kein-datum']) {
      const r = evaluateReviewTrigger({ milestones: ms(8), movedInAt, aiChatUsed: true, now: NOW });
      expect(r.eligible).toBe(false);
      expect(r.eligibleFrom).toBeNull();
    }
  });
});

describe('buildTriggerState', () => {
  const julia = mockBuyers.find(b => b.id === 'julia-m')!;

  it('nutzt den Katalog-Seed, wenn nichts gespeichert ist', () => {
    const s = buildTriggerState(julia, {}, undefined);
    expect(s.milestones.filter(m => m.status === 'done').length).toBe(3);
    expect(s.movedInAt).toBeNull();
    expect(s.aiChatUsed).toBe(true); // Seed-Flag
  });

  it('überschreibt den Seed mit gespeichertem Stand und übernimmt doneAt der Übergabe', () => {
    const s = buildTriggerState(
      julia,
      { uebergabe: { status: 'done', doneAt: ago(9) }, auflassung: { status: 'open', doneAt: null } },
      undefined
    );
    expect(s.movedInAt).toBe(ago(9));
    expect(s.milestones.find(m => m.id === 'auflassung')?.status).toBe('open');
  });

  it('ignoriert doneAt, wenn die Übergabe nicht (mehr) erledigt ist', () => {
    const s = buildTriggerState(julia, { uebergabe: { status: 'open', doneAt: ago(9) } }, undefined);
    expect(s.movedInAt).toBeNull();
  });
});
