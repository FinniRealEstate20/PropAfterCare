'use client';

/**
 * Demo-Zeitreise: Der Reputations-Trigger wartet 7 Tage nach Einzug.
 * Damit das in einer Live-Demo vorführbar ist, kann die Uhr im Cockpit
 * vorgestellt werden. Gilt nur für diesen Browser (localStorage).
 */

const KEY = 'pac:demo-clock:v1';
const DAY_MS = 24 * 60 * 60 * 1000;
export const DEMO_CLOCK_EVENT = 'pac-demo-clock';

export function getOffsetDays(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const n = Number(window.localStorage.getItem(KEY) ?? 0);
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

export function demoNow(): Date {
  return new Date(Date.now() + getOffsetDays() * DAY_MS);
}

function setOffsetDays(days: number) {
  try {
    if (days <= 0) window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, String(days));
  } catch {
    // ignore
  }
  window.dispatchEvent(new Event(DEMO_CLOCK_EVENT));
}

export function advanceDays(days: number) {
  setOffsetDays(Math.min(60, getOffsetDays() + days));
}

export function resetClock() {
  setOffsetDays(0);
}
