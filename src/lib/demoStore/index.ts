import path from 'node:path';
import { createDocumentStore } from './documentStore';
import type { DataStore } from './types';

export type * from './types';

/**
 * Speicher für den Demo-Modus (Beispiel-Käufer ohne Login): Bewertungsanfragen
 * und Formular-Meldungen. Echte Nutzer laufen über Supabase.
 *   Vercel/Serverless → Arbeitsspeicher (flüchtig, für Vorführungen ausreichend)
 *   sonst             → JSON-Datei (PAC_DATA_FILE, Standard .data/pac-demo.json)
 */
export function getDemoStore(): DataStore {
  const g = globalThis as unknown as { __pacDemoStore?: DataStore };
  if (g.__pacDemoStore) return g.__pacDemoStore;
  const file = process.env.VERCEL
    ? null
    : process.env.PAC_DATA_FILE || path.join(process.cwd(), '.data', 'pac-demo.json');
  g.__pacDemoStore = createDocumentStore(file);
  return g.__pacDemoStore;
}
