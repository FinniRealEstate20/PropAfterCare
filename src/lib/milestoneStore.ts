'use client';

import type { MilestoneStatus } from '@/types';

const STORAGE_KEY = 'pac:milestones:v1';
const DONE_AT_KEY = 'pac:milestone-done-at:v1';

interface DoneAtState {
  [buyerId: string]: {
    [milestoneId: string]: string;
  };
}

interface StoredState {
  [buyerId: string]: {
    [milestoneId: string]: MilestoneStatus;
  };
}

function read(): StoredState {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as StoredState) : {};
  } catch {
    return {};
  }
}

function write(state: StoredState) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // quota or disabled — ignore silently
  }
}

function readDoneAt(): DoneAtState {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(DONE_AT_KEY);
    return raw ? (JSON.parse(raw) as DoneAtState) : {};
  } catch {
    return {};
  }
}

function writeDoneAt(state: DoneAtState) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DONE_AT_KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
}

/** Zeitpunkte, zu denen Meilensteine abgehakt wurden (Basis für den Reputations-Trigger). */
export function loadDoneAt(buyerId: string): Record<string, string> {
  return readDoneAt()[buyerId] ?? {};
}

export function loadStatuses(buyerId: string): Record<string, MilestoneStatus> {
  return read()[buyerId] ?? {};
}

export function saveStatus(
  buyerId: string,
  milestoneId: string,
  status: MilestoneStatus
) {
  const state = read();
  if (!state[buyerId]) state[buyerId] = {};
  state[buyerId][milestoneId] = status;
  write(state);

  const doneAt = readDoneAt();
  if (!doneAt[buyerId]) doneAt[buyerId] = {};
  if (status === 'done') doneAt[buyerId][milestoneId] = new Date().toISOString();
  else delete doneAt[buyerId][milestoneId];
  writeDoneAt(doneAt);
}

export function resetBuyer(buyerId: string) {
  const state = read();
  delete state[buyerId];
  write(state);
  const doneAt = readDoneAt();
  delete doneAt[buyerId];
  writeDoneAt(doneAt);
}
