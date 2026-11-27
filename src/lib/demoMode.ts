/**
 * Demo-Modus erlaubt destruktive Komfortfunktionen (Demo-Reset per DELETE,
 * Zeitreise beim Bewertungs-Trigger).
 *   PAC_DEMO_MODE=true  → an
 *   PAC_DEMO_MODE=false → aus
 *   nicht gesetzt       → an, solange keine echte Datenbank (DATABASE_URL) hängt
 */
export function isDemoMode(): boolean {
  const flag = process.env.PAC_DEMO_MODE;
  if (flag === 'true') return true;
  if (flag === 'false') return false;
  return !process.env.DATABASE_URL;
}

export const DEMO_DISABLED_RESPONSE = { error: 'demo_mode_disabled' } as const;
