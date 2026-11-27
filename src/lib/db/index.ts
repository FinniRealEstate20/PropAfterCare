import path from 'node:path';
import { createDocumentStore } from './documentStore';
import { createPostgresStore } from './postgresStore';
import type { DataStore } from './types';

export type * from './types';

/**
 * Wählt den Speicher:
 *   DATABASE_URL gesetzt        → Postgres/Supabase
 *   sonst, Serverless (Vercel)  → Arbeitsspeicher (mit Warnung – Daten flüchtig)
 *   sonst                       → JSON-Datei (PAC_DATA_FILE, Standard .data/pac-store.json)
 */
export function getDataStore(): DataStore {
  const g = globalThis as unknown as { __pacDataStore?: DataStore };
  if (g.__pacDataStore) return g.__pacDataStore;

  const dbUrl = process.env.DATABASE_URL;
  let store: DataStore;
  if (dbUrl) {
    store = createPostgresStore(dbUrl);
  } else if (process.env.VERCEL) {
    console.warn('[db] Kein DATABASE_URL auf Vercel – Daten liegen nur im Arbeitsspeicher und gehen verloren.');
    store = createDocumentStore(null);
  } else {
    const file = process.env.PAC_DATA_FILE || path.join(process.cwd(), '.data', 'pac-store.json');
    store = createDocumentStore(file);
  }
  console.log(`[db] Speicher: ${store.kind}`);
  g.__pacDataStore = store;
  return store;
}
