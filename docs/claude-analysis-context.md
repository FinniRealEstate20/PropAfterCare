# PropAfterCare – Analyse-Kontext für Claude

> **Zweck:** Maschinenorientierte Wissensbasis, damit eine Claude-Session das Projekt ohne Vorwissen
> analysieren, bewerten und weiterbauen kann. Dicht, mit Dateiverweisen, Invarianten, bekannten
> Schwachstellen und reproduzierbaren Prüfrezepten.
> **Stand:** Commit `e4ac2aa`, Branch `claude/elegant-dirac-hsnhvv`, 2026-11-27.
> **Menschenlesbares Gegenstück:** [`status-report-2026-11.md`](./status-report-2026-11.md).
> **Ältere Dokumente:** `briefing-v1.1.md` (Konzept, weiterhin gültig), `briefing-handoff.md` und
> `analyst-workflows.md` (Stand `60dc90e`, bei Status und Backend-Lücken **veraltet** – bei
> Widerspruch gilt dieses Dokument).

---

## 0. Lesereihenfolge für eine neue Session

1. Dieses Dokument, §1–§4 (Architektur, Vertrauensgrenzen, Invarianten)
2. `src/lib/db/types.ts` (Datenvertrag) → `src/lib/reputation/runner.ts` (Kernlogik)
3. §7 (bekannte Schwachstellen), bevor du etwas „fixt“ – vieles ist bewusst so
4. §8 (Prüfrezepte), bevor du etwas als erledigt meldest

---

## 1. Systemüberblick

```
Browser (Käufer)                 Browser (Makler)              Backoffice (Gründer)
  /de/dashboard ──POST──┐          /de/broker ◄──poll 4s──┐       /de/admin/* (Middleware-Guard)
  /de/chat ─────POST──┐ │          /de/broker/reputation  │         │ PATCH /api/form-reports
  /de/documents/[id]  │ │            ▲ poll 5s            │         ▼
     ├ POST submissions│ │           │                    │   ┌──────────────────────────┐
     └ POST form-reports│ ▼          │                    └───┤ Next.js API (nodejs)      │
                        ▼ /api/milestones ────────────────────┤  getDataStore()           │
                     /api/chat (markChatUsed)                 │   ├ documentStore (file)  │
                                                              │   └ postgresStore (PG)    │
  Vercel Cron 09:17 UTC ─GET Bearer CRON_SECRET─► /api/cron/review-trigger ─► runner ─► Resend
```

- **Stack:** Next.js 14.2.15 App Router, React 18, TS 5.6, Tailwind 3.4, next-intl 3.21, postgres.js 3.4.5, @anthropic-ai/sdk 0.30, jsPDF 4.2.
- **Größe:** 86 TS/TSX-Dateien, ca. 8.500 Zeilen; 14 Seiten, 10 API-Routen; 25 Commits.
- **Locale:** nur `de` aktiv (`src/i18n/config.ts`), Texte in `src/i18n/locales/de.json`.
- **Persistenzwahl** (`src/lib/db/index.ts:14`):
  - `DATABASE_URL` gesetzt → Postgres
  - sonst auf Vercel → Speicher (flüchtig, mit Warnung)
  - sonst → JSON-Datei `.data/pac-store.json` (`PAC_DATA_FILE`)

---

## 2. Modul-Karte (was wo liegt)

| Schicht | Dateien | Verantwortung |
|---|---|---|
| Datenvertrag | `src/lib/db/types.ts` | `DataStore`-Interface; alle IDs nach außen sind Slugs/öffentliche IDs |
| Datei- und Speicher-Store | `src/lib/db/documentStore.ts` | Ein JSON-Dokument, serialisierte Mutationen (Promise-Queue), atomares Schreiben (tmp + rename) |
| Postgres-Store | `src/lib/db/postgresStore.ts` | SQL über postgres.js, `prepare:false` (Supabase-Pooler), Slug→UUID-Joins |
| Schema | `supabase/migrations/0001_init.sql`, `0002_app_identifiers.sql`, `supabase/seed.sql` | 7 Tabellen, Enums, RLS, Views `curator_points_quarter`, `broker_submission_feed` |
| Schema-Setup | `scripts/db-setup.sh [--local]` | spielt Migrationen + Seed ein; `--local` legt `auth`-Stub an (`supabase/test/auth_stub.sql`) |
| Trigger-Logik (pure) | `src/lib/reputation/trigger.ts` | `evaluateReviewTrigger()` – 3 Bedingungen, Konstanten `MIN_DAYS_AFTER_MOVE_IN=7`, `MIN_MILESTONES_DONE=5`, `MOVE_IN_MILESTONE='uebergabe'` |
| Trigger-Zustand (pure) | `src/lib/reputation/state.ts` | `buildTriggerState()` = Katalog-Seed + gespeicherter Stand |
| Trigger-Ausführung | `src/lib/reputation/runner.ts` | `processReviewRequest()` (Cockpit + Cron), `runReviewTrigger()` (alle Käufer) |
| Mail | `src/lib/reputation/email.ts`, `src/lib/mailer.ts` | White-Label-Mail (Text + HTML, HTML-escaped); Resend oder Vorschau |
| Mitkuration | `src/lib/curation/server.ts` | Gründe, Punkte (`POINTS_PER_CONFIRMED_REPORT=1`), `formsUnderReview()` |
| Einreichungen | `src/lib/submissions/server.ts` | `SRV-XXXX-XXXXXXXX`-Belege, Upsert über `clientReceiptId` |
| Auth Backoffice | `src/lib/auth/backoffice.ts`, `src/middleware.ts`, `src/app/api/backoffice/session/route.ts` | HMAC-Sitzungscookie (Web Crypto, edge-fähig), Login-Drosselung |
| Demo-Modus | `src/lib/demoMode.ts`, `src/lib/demoClock.ts` (Client) | erlaubt DELETE-Endpunkte und Zeitreise |
| Katalog / Mock | `src/lib/mockData.ts`, `src/lib/milestones.ts`, `src/lib/documents.ts` | 1 Makler, 3 Käufer, 13 Meilensteine, 17 Formulare – **weiterhin die Quelle für Käufer/Makler-Stammdaten** |
| Client-Caches | `src/lib/milestoneStore.ts`, `profileStore.ts`, `submissionStore.ts` | localStorage; Profil (IBAN, Steuer-ID) **nur** hier |

### API-Routen

| Route | Methoden | Schutz | Anmerkung |
|---|---|---|---|
| `/api/milestones` | GET, POST, DELETE | keiner (Käufer = Cookie) | POST validiert, dass der Meilenstein zum Käufer gehört; `DELETE ?all=1` nur im Demo-Modus |
| `/api/chat` | POST | keiner | markiert `chatUsage` für den aktiven Käufer; Modell `claude-sonnet-4-6` (`route.ts:50`) |
| `/api/submissions` | GET, POST, DELETE | DELETE: Demo-Modus | Käufer aus Body (falls bekannt), sonst Cookie |
| `/api/review-requests` | GET, POST, DELETE | DELETE: Demo-Modus | POST nimmt nur `buyerId` (+ `simulatedNow` im Demo-Modus, max. +60 Tage) |
| `/api/cron/review-trigger` | GET | `Bearer CRON_SECRET`; ohne Secret 503 | täglich via `vercel.json` |
| `/api/form-reports` | GET, POST, PATCH, DELETE | PATCH: Backoffice-Sitzung; DELETE: Demo-Modus | POST offen (Käufer und Makler melden) |
| `/api/backoffice/session` | GET, POST, DELETE | – | Login/Logout; 5 Fehlversuche pro IP und Minute |
| `/api/active-buyer` | POST | keiner | setzt das Demo-Cookie `pac-active-buyer` |
| `/api/lookup/address`, `/api/lookup/place` | GET | keiner | Nominatim/OpenPLZ-Proxy mit Mock-Fallback |

---

## 3. Vertrauensgrenzen (wichtig für jede Sicherheitsanalyse)

| Eingabe | Vertrauen | Begründung |
|---|---|---|
| Cookie `pac-active-buyer` | **keins** – frei setzbar | Demo-Identität; jeder kann sich als jeder Käufer ausgeben. Wird erst durch Supabase-Auth ersetzt |
| `buyerId` im Body von `/api/review-requests` | gering | Der Server bewertet **nur eigenen Stand**. Missbrauch höchstens: Versand für einen ohnehin berechtigten Käufer auslösen (idempotent, max. 1×) |
| `simulatedNow` | nur im Demo-Modus | sonst ignoriert (`review-requests/route.ts`, `resolveNow`) |
| Cookie `pac-backoffice` | hoch | HMAC mit `BACKOFFICE_PASSWORD`; Passwortwechsel macht alle Sitzungen ungültig |
| `Authorization: Bearer CRON_SECRET` | hoch | String-Vergleich (nicht konstantzeitlich – bei langem Zufalls-Secret akzeptabel) |
| Postgres-Verbindung | volle Rechte | **umgeht RLS**; Zugriffsregeln setzt ausschließlich die API-Schicht durch. RLS-Policies sind Schutz in der Tiefe für späteren direkten Client-Zugriff |

---

## 4. Invarianten (bei Änderungen nicht brechen)

1. **Trigger nur aus Server-Stand.** `processReviewRequest` liest Meilensteine und Chat-Nutzung aus dem `DataStore`, nie aus dem Request. Client-Panel und Server nutzen dieselben puren Funktionen (`state.ts` + `trigger.ts`) → Anzeige = Entscheidung.
2. **Höchstens eine erfolgreiche Bewertungsanfrage pro Käufer.**
   - App-Ebene: `findActiveReviewRequest` (delivery ≠ failed)
   - DB-Ebene: partieller Unique-Index `review_requests_one_per_buyer`
   - Fehlgeschlagene Zustellungen dürfen wiederholt werden.
3. **Höchstens eine offene Meldung pro (Formular, Makler).** App prüft vorher; DB-Index `form_reports_one_open`; Postgres-Insert mit `on conflict do nothing` gegen Rennen.
4. **`done_at` ⇔ `status='done'`** (CHECK in `buyer_milestones`). Erneutes „done“ behält den ursprünglichen Zeitstempel. Das ist entscheidend für die 7-Tage-Regel, sonst lässt sich die Uhr durch Re-Toggle zurücksetzen.
5. **Einreichungen idempotent** über `(buyer, clientReceiptId)`. Der Server-Beleg bleibt bei Updates gleich.
6. **Keine internen UUIDs nach außen.** Käufer und Makler laufen über Slugs (`julia-m`, `thomas-k`), Belege über `KUR-`/`REV-`/`SRV-`.
7. **Destruktive Endpunkte nur im Demo-Modus.** Default: an ohne `DATABASE_URL`, aus mit `DATABASE_URL`.
8. **Keine Emojis im UI.** Icons aus `src/components/icons.tsx` (Konvention seit `d52235a`).
9. **Bestätigte Meldung = +1 Punkt, Zurückweisung = 0, keine Strafe** (Konzept §5.6).

---

## 5. Domänenregeln (Kurzreferenz aus dem Konzept)

- **Käufertypen:** `ownUse` (9 Meilensteine), `investment-self` (9), `investment-managed` (7). Seed-Status steht in `mockData.ts`.
- **„Eingezogen“** = Meilenstein `uebergabe` („Übergabeprotokoll vorbereiten“).
  - Achtung: Für Kapitalanleger ist das semantisch eher „Übergabe“ als Einzug. Die Bewertungslogik ist für sie dieselbe – fachlich zu prüfen.
- **Trigger:** eingezogen ≥ 7 Tage **und** ≥ 5 erledigt **und** Chat ≥ 1×.
  - Alle drei Mock-Käufer haben `aiChatUsed: true` im Seed → Bedingung 3 ist für sie immer erfüllt.
- **Mitkuration:** 48-h-SLA (nur Anzeige, keine Eskalation), Belohnungsstufen 3/6/9 pro Quartal.
  - Die Quartalspunkte im Cockpit sind **Mock-Startwert (4) + alle bestätigten Punkte** ohne Quartalsfilter (siehe §7).
- **Formular-Quelltypen:** `inhouse` · `external_link` · `communal_pdf`.

---

## 6. Datenflüsse (Sequenzen)

**Meilenstein abhaken**
1. `InteractiveDashboard.toggle`
2. → localStorage (`milestoneStore.saveStatus`)
3. → `POST /api/milestones`
4. → `store.setMilestoneStatus` (setzt `doneAt`)
5. Makler-Cockpit (`InteractiveBrokerList`) pollt `GET /api/milestones` alle 4 s; Server gewinnt über localStorage.

**Bewertungsanfrage (Cron)**
1. Vercel Cron → `GET /api/cron/review-trigger`
2. → `runReviewTrigger(now)` iteriert `mockBuyers`
3. → je Käufer `processReviewRequest`:
   1. Duplikat-Check
   2. `loadTriggerState`
   3. `evaluateReviewTrigger`
   4. `buildReviewEmail`
   5. `sendMail` (Resend oder `preview`)
   6. `insertReviewRequest(source:'cron')`
4. Fehler bei einem Käufer stoppen die anderen nicht.

**Mitkuration**
1. `ReportOutdatedButton` / `CuratorReportsPanel` → `POST /api/form-reports`
2. → `createReport` (Duplikat → `duplicate:true`)
3. → Seiten rendern `under_review` über `formsUnderReview()`
4. → Backoffice `PATCH` (Sitzung nötig) → `resolveReport` → Punkte live im Kuratoren-Cockpit.

---

## 7. Bekannte Schwachstellen und technische Schulden (priorisiert)

| # | Schwere | Befund | Ort | Empfohlene Lösung |
|---|---|---|---|---|
| S1 | **kritisch vor Pilot** | Keine Käufer- und Makler-Auth. Identität = frei setzbares Cookie. Makler-Cockpit (Namen, Adressen, Einreichungen) ist öffentlich | `src/lib/activeBuyer.ts`, alle `/de/broker*` | Supabase Auth (Magic Link). `buyers.auth_user_id` und `brokers.auth_user_id` existieren schon. Middleware-Guard analog zum Backoffice |
| S2 | hoch | Käufer- und Makler-Stammdaten kommen aus `mockData.ts`, nicht aus der DB. Cron iteriert `mockBuyers` | `runner.ts:70`, `getBuyer()` | Repository `buyers`/`brokers` im `DataStore`; Cron über DB-Query (`buyer_milestones_done_idx`) |
| S3 | hoch | Mehrmandantenfähigkeit fehlt: `mockBroker` überall hart verdrahtet (Mail-Absender, Report-Zuordnung, Kennzahlen) | diverse | Makler aus Sitzung bzw. `buyer.broker_id` ableiten |
| S4 | mittel | Profil (IBAN, Steuer-ID) nur in localStorage; `buyer_profiles` ungenutzt. Datenschutz-positiv, aber nicht geräteübergreifend | `profileStore.ts` | Mit Auth in `buyer_profiles`; Verschlüsselung (Supabase Vault/pgsodium) erwägen |
| S5 | mittel | `POST /api/form-reports` und `/api/milestones` ohne Rate-Limit → Spam möglich | Routen | Nach Auth: pro Nutzer drosseln |
| S6 | mittel | Login-Drosselung, Datei-Store und Postgres-Singleton liegen in `globalThis` → nur Einzelinstanz-korrekt. Datei-Store ist bei mehreren Instanzen inkonsistent | `backoffice/session/route.ts:17`, `documentStore.ts` | Produktion: Postgres; Drosselung später in Redis bzw. Upstash oder in der DB |
| S7 | mittel | Kennzahlen „18 Bewertungen, Ø 4,9, 64 %“ sind Mock; nur `requestsSent` ist teilweise echt | `mockData.ts:15`, `reputation/page.tsx` | Google Business Profile API oder manuelle Erfassung; Conversion = Bewertungen / Anfragen |
| S8 | mittel | Quartalspunkte ohne Quartalsfilter (bestätigte Punkte summiert über alle Zeit) | `curation/server.ts` `confirmedPointsFor` | View `curator_points_quarter` nutzen bzw. nach `resolvedAt` filtern |
| S9 | niedrig | `DemoReset` wird auch außerhalb des Demo-Modus angezeigt (DELETE liefert dann 403, Seite lädt neu) | `src/app/[locale]/layout.tsx:30` | Nur rendern, wenn `isDemoMode()` (Server-Prop) |
| S10 | niedrig | `loadDoneAt` und das lokale `pac:milestone-done-at:v1` sind seit dem Server-Trigger redundant | `milestoneStore.ts:59` | entfernen |
| S11 | niedrig | Chat-Modell-ID `claude-sonnet-4-6` ist veraltet; aktuelle Familie ist Claude 5 | `api/chat/route.ts:50` | Mit Skill `claude-api` aktuelle ID prüfen und umstellen; Antwortqualität evaluieren |
| S12 | niedrig | Makler-Foto von Unsplash (externer Abruf, DSGVO; ohne Netz 500er im Image-Optimizer) | `mockData.ts:12` | Lokales Asset unter `public/` |
| S13 | erledigt | Prüf-Bot + 18 Vitest-Tests + Browser-Strecke (§13) | `scripts/checker/`, `tests/unit/` | Postgres-Store-Unit-Tests ergänzen |
| S17 | mittel | Next.js 14.2.35: kritische Middleware-Lücke (CVE-2025-29927) geschlossen; verbleibende High/Critical-Advisories (u. a. RSC-DoS, Server Actions) erst in Next ≥ 15 behoben | `package.json` | Major-Upgrade auf Next 15/16 (async `params` ist bereits umgesetzt); next-intl mit anheben |
| S14 | niedrig | Cron-Secret-Vergleich nicht konstantzeitlich | `cron/review-trigger/route.ts` | `timingSafeEqual` |
| S15 | Info | Nur Bewertungs-Mail gebaut; Willkommens- und Erinnerungs-Mails (Konzept: 2–3×/Woche bei kritischen Fristen) fehlen | – | `mailer.ts` wiederverwenden; Cron-Erweiterung |
| S16 | Info | PDFs sind Demo-Quittungen, kein Field-Mapping in Original-Behörden-PDFs | `src/lib/pdf.ts` | pdf-lib AcroForm-Mapping für die Top-3-Formulare |

**Bewusste Entscheidungen (nicht „fixen“ ohne Rücksprache):**
- Postgres-Verbindung umgeht RLS (Server-only-Zugriff, einfacher und schneller). RLS bleibt als Schutzschicht für später.
- Käufer-Hinweise auf veraltete Formulare werden dem betreuenden Makler zugerechnet (der Punkt geht an den Makler).
- Datei-Store als Default, damit die Demo ohne Infrastruktur läuft.
- Zeitreise nur im Demo-Modus.

---

## 8. Prüfrezepte (reproduzierbar)

```bash
npm ci
npm run lint && npm run typecheck && npm run build      # Erwartung: 0 Fehler

# Lokales Postgres (in Cloud-Sessions vorhanden unter /usr/lib/postgresql/16/bin)
PGD=/var/tmp/pgdata; useradd -m postgres 2>/dev/null; mkdir -p $PGD; chown postgres $PGD; chmod 700 $PGD
su postgres -c "/usr/lib/postgresql/16/bin/initdb -D $PGD -A trust -U postgres"
su postgres -c "/usr/lib/postgresql/16/bin/pg_ctl -D $PGD -o '-p 5433 -k /tmp' -l $PGD/log start"
psql postgres://postgres@localhost:5433/postgres -c "create database pac_test"
DATABASE_URL=postgres://postgres@localhost:5433/pac_test ./scripts/db-setup.sh --local
#   Achtung: postgres.js versteht kein ?host=/tmp in der URL → TCP-URL verwenden.

# Server starten (Env-Variablen gelten nur in DERSELBEN Shell wie der Start!)
export BACKOFFICE_PASSWORD=testpasswort-123 CRON_SECRET=cron-test-secret PAC_INSECURE_COOKIES=1
# optional: export DATABASE_URL=postgres://postgres@localhost:5433/pac_test
npx next start -p 3123 &
#   Vor einem Neustart: pkill -f next-server  (pkill -f "next start" trifft den Prozess NICHT
#   → alter Server liefert Seiten mit gelöschten Chunks aus → keine Hydration).
```

**Erwartete Ergebnisse (verifiziert am 2026-11-27, Datei- und Postgres-Store):**

| Prüfung | Erwartung |
|---|---|
| `POST /api/milestones` mit fremdem Meilenstein (z. B. `afa` für Julia) | 400 |
| Cron ohne bzw. mit falschem Secret | 401 / 401; ohne `CRON_SECRET`-Env: 503 |
| Cron am Einzugstag | Julia `not_eligible` („Noch 7 Tage Wartezeit“) |
| `done_at` für `uebergabe` −8 Tage, Neustart, Cron 2× | Lauf 1 `sent:1`, Lauf 2 `duplicate:1`; Daten überleben den Neustart |
| `/de/admin/curation` ohne Sitzung | 307 → `/de/admin/login?next=…`; mit Sitzung 200; gefälschtes Cookie 307 |
| `PATCH /api/form-reports` ohne Sitzung | 401; mit Sitzung 200 |
| Gleiche Meldung 2× | gleiche `KUR-`-ID, `duplicate:true` |
| Einreichung 2× mit gleicher `clientReceiptId` | 1 Datensatz, gleicher `SRV-`-Beleg, Status aktualisiert |
| `DELETE /api/review-requests` | Datei-Store 200, Postgres-Store 403 |
| Zwei getrennte Browser-Kontexte: Käufer hakt 3 Meilensteine ab | Makler-Cockpit springt von 3/9 auf 6/9 (≤ 5 s) |

Die Testskripte der Session lagen im Scratchpad und sind nicht eingecheckt. → S13: Als Vitest/Playwright-Suite nachbauen.

---

## 9. Backlog mit Akzeptanzkriterien (empfohlene Reihenfolge)

1. **Supabase Auth (Magic Link) für Käufer und Makler** – löst S1. *Blocker:* Supabase-Projekt und Keys vom Nutzer.
   - **AK:** `/de/dashboard` und `/de/broker*` ohne Sitzung → Login-Redirect.
   - **AK:** Käufer-ID kommt aus der Sitzung; `pac-active-buyer` nur noch im Demo-Modus.
   - **AK:** Makler sieht nur eigene Käufer.
2. **Stammdaten aus der DB** – löst S2 und S3.
   - **AK:** Neuer Käufer per Makler-Formular anlegbar.
   - **AK:** Cron iteriert DB-Käufer.
   - **AK:** Mail-Absender = Makler des Käufers.
3. **Testsuite** – löst S13.
   - **AK:** Vitest deckt alle Zweige von `evaluateReviewTrigger` ab, ebenso `documentStore`-Idempotenz und Duplikat-Regeln.
   - **AK:** Postgres-Store-Tests laufen gegen die lokale PG-Instanz.
   - **AK:** Playwright-Smoke über die Demo-Strecke (§6 im Status-Report).
4. **Echte Reputations-KPIs und Quartalsfilter** – löst S7 und S8.
5. **Willkommens- und Erinnerungs-Mails** – löst S15. Inklusive Abmelde-Link und Versandprotokoll.
6. **Aufräumen** – S9, S10, S11, S12, S14.
7. **PDF-Field-Mapping** für die Top-3-Kommunalformulare – löst S16.
8. Danach: CRM-Webhook (Zapier-first), Sprachen TR/AR/RU, Mehr-Regionen-Katalog.

---

## 10. Analyse-Checklisten (für Folgeaufträge)

**Sicherheitsreview**
- Jede neue Route: Wer ist der Aufrufer? Woher kommt die Identität? Welche Eingaben sind vertrauenswürdig? (§3)
- Destruktiv? → `isDemoMode()` oder Rolle prüfen.
- Personenbezogene Daten in Logs? (`console.log` in den Routen loggt IDs und E-Mail-Empfänger – für Produktion prüfen)

**Datenmodell-Änderung**
- `types.ts` → beide Stores → neue Migration `000N_*.sql` (nie alte Migrationen editieren) → `seed.sql` → §8-Rezepte mit beiden Stores.

**Fachliche Konsistenz**
- Regeln gegen `briefing-v1.1.md` §5.5/§5.6/§16 prüfen.
- Anzeige im Cockpit muss dieselbe pure Funktion nutzen wie der Server (Invariante 1).

**Produkt-/Pitch-Analyse**
- Klar trennen: echt (🟢 im Status-Report) vs. Mock (S7) vs. fehlt (S1–S3, S15, S16).
- Wichtigste Kennzahl für den Makler-ROI: Anzahl versandter Anfragen × Conversion. Heute nur der erste Faktor echt messbar.

**Bevor „fertig“ gemeldet wird**
- lint + typecheck + build grün.
- Relevante §8-Zeilen mit **beiden** Stores geprüft.
- UI-Änderungen im Browser angesehen.

---

## 11. Umgebungsvariablen (vollständig)

| Variable | Pflicht | Wirkung |
|---|---|---|
| `DATABASE_URL` | für Pilot | Postgres-Store; schaltet den Demo-Modus standardmäßig aus |
| `PAC_DATA_FILE` | nein | Pfad des Datei-Stores |
| `PAC_DEMO_MODE` | nein | `true`/`false` überschreibt den Default |
| `BACKOFFICE_PASSWORD` | für Backoffice | min. 8 Zeichen; fehlt → Backoffice gesperrt |
| `CRON_SECRET` | für Cron | fehlt → Cron-Endpunkt 503 |
| `PAC_INSECURE_COOKIES` | nur lokal | erlaubt Backoffice-Cookie ohne `Secure` unter http im Prod-Build |
| `RESEND_API_KEY`, `MAIL_FROM` | für echten Mailversand | fehlen → Vorschau-Modus |
| `ANTHROPIC_API_KEY` | nein | fehlt → Demo-Antworten im Chat |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | für Auth (noch nicht genutzt) | `src/lib/supabase.ts` vorbereitet |

---

## 13. Bots (Prüf-Bot und Fix-Bot)

| | Prüf-Bot | Fix-Bot |
|---|---|---|
| Art | deterministisches Skript | geplante Claude-Session (täglich, neue Session pro Lauf) |
| Einstieg | `npm run check` (`scripts/checker/run.mjs`) | Anweisung `docs/bots/fix-bot.md` |
| Läuft | lokal; GitHub Actions bei Push, PR, alle 6 h (`.github/workflows/checker.yml`, geplant nur auf dem Standard-Branch) | täglich, Branch `claude/fix-bot`, ein rollierender PR |
| Ausgabe | `reports/checker/latest.{json,md}`, `history.jsonl`, Screenshots; Issue mit Label `pruef-bot` bei Fehlschlag im geplanten Lauf | Commits mit Fixes, `docs/bot-reports/JJJJ-MM-TT.{md,pdf}`, PR-Kommentar |
| Grenzen | – | Darf nie Checks abschwächen, nie mergen oder force-pushen, keine Major-Upgrades, keine alten Migrationen editieren |

Prüf-Bot-Stufen:
1. Lint
2. Typen
3. Vitest (`tests/unit/*`)
4. Build
5. Statische Warnungen (Modell-ID, externe Assets, `npm audit`)
6. API-Prüfungen (`api-checks.mjs`, 17 Checks) je Store; Postgres nur mit `CHECKER_DATABASE_URL` – **die DB wird geleert!**
7. Browser-Strecke (`e2e.mjs`, 5 Checks, zwei Kontexte)

Server-Start über `scripts/checker/server.mjs` als eigene Prozessgruppe, löst die `next-server`-Waisen-Falle aus §8.

**Neue Prüfung hinzufügen:** in `api-checks.mjs` per `check(name, fn)` – `fn` wirft bei Fehler. Regressionsprüfung für jeden behobenen Fehler ist Pflicht (Fix-Bot-Regel).

PDF-Erzeugung: `npm run report:pdf -- <md> <pdf>` (`scripts/report-pdf.mjs`, marked + Chromium).

## 12. Commit-Historie dieser Ausbaustufe

```
e4ac2aa feat: persistent storage, backoffice login, automatic review trigger
c20fd0a feat: reputation trigger, curation loop and Supabase schema
3d0dac5 docs: add analyst-oriented workflow & improvement briefing   ← Stand der älteren Docs
```
