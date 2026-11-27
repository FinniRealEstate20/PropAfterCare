'use client';

/** Merkt sich pro Käufer, ob der KI-Chat genutzt wurde (Trigger-Bedingung 3). */

const KEY = 'pac:chat-used:v1';

function readActiveBuyerId(): string | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.split('; ').find(c => c.startsWith('pac-active-buyer='));
  return match ? decodeURIComponent(match.split('=')[1]) : 'julia-m';
}

function read(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function markChatUsed(buyerId: string | null = readActiveBuyerId()) {
  if (!buyerId || typeof window === 'undefined') return;
  const state = read();
  if (state[buyerId]) return;
  state[buyerId] = new Date().toISOString();
  try {
    window.localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
}

export function hasUsedChat(buyerId: string): boolean {
  return Boolean(read()[buyerId]);
}
