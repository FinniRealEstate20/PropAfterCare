/** true, sobald Supabase (URL + Anon-Key + Service-Key) vollständig konfiguriert ist. */
export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY &&
      process.env.SUPABASE_SERVICE_ROLE_KEY
  );
}

/**
 * Demo-Modus erlaubt Komfortfunktionen für Vorführungen (Demo-Reset per
 * DELETE, Zeitreise beim Bewertungs-Trigger).
 *   PAC_DEMO_MODE=true  → an
 *   PAC_DEMO_MODE=false → aus
 *   nicht gesetzt       → an, solange Supabase nicht konfiguriert ist
 */
export function isDemoMode(): boolean {
  const flag = process.env.PAC_DEMO_MODE;
  if (flag === 'true') return true;
  if (flag === 'false') return false;
  return !isSupabaseConfigured();
}

export const DEMO_DISABLED_RESPONSE = { error: 'demo_mode_disabled' } as const;
