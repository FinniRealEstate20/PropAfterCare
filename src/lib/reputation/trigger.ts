import type { Milestone } from '@/types';

/**
 * Reputations-Trigger (Konzept-Briefing v1.1, §5.5 / §16).
 *
 * ALLE Bedingungen müssen erfüllt sein, bevor die Bewertungs-Mail rausgeht:
 *   1. Meilenstein "Eingezogen" (= Übergabe erledigt) liegt ≥ 7 Tage zurück
 *   2. ≥ 5 Meilensteine insgesamt erledigt
 *   3. KI-Chat ≥ 1× genutzt
 *
 * Reine Funktion ohne Seiteneffekte – läuft identisch im Browser (Cockpit-Vorschau)
 * und auf dem Server (Validierung vor dem Versand bzw. später im Cron-Job).
 */

export const MOVE_IN_MILESTONE = 'uebergabe' as const;
export const MIN_DAYS_AFTER_MOVE_IN = 7;
export const MIN_MILESTONES_DONE = 5;

const DAY_MS = 24 * 60 * 60 * 1000;

export type TriggerConditionKey = 'movedIn' | 'milestones' | 'chat';

export interface TriggerCondition {
  key: TriggerConditionKey;
  met: boolean;
  label: string;
  detail: string;
}

export interface TriggerInput {
  milestones: readonly Pick<Milestone, 'id' | 'status'>[];
  /** ISO-Zeitpunkt, zu dem "Eingezogen" abgehakt wurde. */
  movedInAt?: string | null;
  aiChatUsed: boolean;
  now?: Date;
}

export interface TriggerEvaluation {
  eligible: boolean;
  conditions: TriggerCondition[];
  /** Frühester Zeitpunkt, an dem die 7-Tage-Bedingung erfüllt ist (falls eingezogen). */
  eligibleFrom: string | null;
  daysUntilEligible: number | null;
  doneCount: number;
}

export function evaluateReviewTrigger(input: TriggerInput): TriggerEvaluation {
  const now = input.now ?? new Date();
  const doneCount = input.milestones.filter(m => m.status === 'done').length;
  const moveInDone = input.milestones.some(
    m => m.id === MOVE_IN_MILESTONE && m.status === 'done'
  );

  const movedInTs =
    moveInDone && input.movedInAt ? new Date(input.movedInAt).getTime() : NaN;
  const hasMoveInTs = Number.isFinite(movedInTs);
  const eligibleFromTs = hasMoveInTs ? movedInTs + MIN_DAYS_AFTER_MOVE_IN * DAY_MS : NaN;
  const daysSinceMoveIn = hasMoveInTs
    ? Math.floor((now.getTime() - movedInTs) / DAY_MS)
    : null;
  const movedInMet = hasMoveInTs && now.getTime() >= eligibleFromTs;

  let movedInDetail: string;
  if (!moveInDone) movedInDetail = 'Übergabe noch nicht abgehakt';
  else if (!hasMoveInTs) movedInDetail = 'Einzugsdatum unbekannt';
  else if (movedInMet) movedInDetail = `Eingezogen vor ${daysSinceMoveIn} Tagen`;
  else {
    const remaining = Math.max(1, Math.ceil((eligibleFromTs - now.getTime()) / DAY_MS));
    movedInDetail = `Noch ${remaining} ${remaining === 1 ? 'Tag' : 'Tage'} Wartezeit`;
  }

  const conditions: TriggerCondition[] = [
    {
      key: 'movedIn',
      met: movedInMet,
      label: `Eingezogen ≥ ${MIN_DAYS_AFTER_MOVE_IN} Tage`,
      detail: movedInDetail
    },
    {
      key: 'milestones',
      met: doneCount >= MIN_MILESTONES_DONE,
      label: `≥ ${MIN_MILESTONES_DONE} Meilensteine erledigt`,
      detail: `${doneCount} von ${input.milestones.length} erledigt`
    },
    {
      key: 'chat',
      met: input.aiChatUsed,
      label: 'KI-Chat ≥ 1× genutzt',
      detail: input.aiChatUsed ? 'Genutzt' : 'Noch nicht genutzt'
    }
  ];

  const daysUntilEligible = hasMoveInTs
    ? Math.max(0, Math.ceil((eligibleFromTs - now.getTime()) / DAY_MS))
    : null;

  return {
    eligible: conditions.every(c => c.met),
    conditions,
    eligibleFrom: hasMoveInTs ? new Date(eligibleFromTs).toISOString() : null,
    daysUntilEligible,
    doneCount
  };
}
