# PropAfterCare – Analyse-Kontext für Claude

> **Zweck:** Dichte, maschinenorientierte Wissensbasis, damit eine Claude-Session (Analyse, Fix-Bot, Weiterentwicklung) das Projekt ohne Vorwissen bewerten und sicher ändern kann.
> **Stand:** Branch `claude/propaftercare-mvp-MVJBG` (Hauptzweig, vermutlich Vercel-Produktion), 2026-11-27.
> **Menschenlesbar:** [`status-report-2026-11.md`](./status-report-2026-11.md) · **Konzept:** [`briefing-v1.1.md`](./briefing-v1.1.md) · **Hand-off (Juni):** [`briefing-handoff.md`](./briefing-handoff.md)
> **Branch-Hinweis:** `claude/elegant-dirac-hsnhvv` war eine Parallelentwicklung auf älterer Basis; alle Inhalte sind hierher portiert. Dieser Branch ist überholt.

---

## 0. Lesereihenfolge
1. §1–§4: Architektur, zwei Betriebsmodi, Vertrauensgrenzen, Invarianten
2. §7: bekannte Schwachstellen – vieles ist bewusst so, erst lesen, dann „fixen“
3. §8: Prüf-Bot – nichts als erledigt melden, bevor `npm run check` grün ist

---

## 1. System in Zahlen

| | |
|---|---|
| Stack | Next.js 14.2.35 (App Router), React 18, TypeScript 5.6, Tailwind 3.4, next-intl 3.21 (nur `de`) |
| Backend | Supabase (Auth per Magic Link, Postgres mit RLS, Storage), `@supabase/ssr` |
| Dienste | Resend (E-Mail), Stripe (Abos), Anthropic (Chat), Nominatim/OpenPLZ (Adressen) |
| Umfang | 153 TS/TSX-Dateien, ca. 15.400 Zeilen; 22 Seiten, 23 API-Routen; 4 Migrationen |
| Qualität | `npm run check`: 35 Prüfungen, alle grün; Vitest 18 Tests; GitHub Actions bei Push, PR, alle 6 h |

---

## 2. Zwei Betriebsmodi (wichtigste Architekturregel)

| | **Echter Modus** (eingeloggt) | **Demo-Modus** (ohne Login / ohne Supabase) |
|---|---|---|
| Identität | Supabase-Sitzung → `getSession()` (`src/lib/auth/getUser.ts`): `{userId, role: broker\|buyer, orgId}` | Cookie `pac-active-buyer` (Mock-Käufer Julia/Lukas/Sabine) oder `demo-self` (eigene Eingabe, `src/lib/demoBuyer.ts`) |
| Daten | Supabase-Tabellen, mandantengetrennt über `org_id` | `src/lib/mockData.ts` + Browser-`localStorage` + Demo-Speicher (`src/lib/demoStore`, Datei oder Speicher) |
| Käufer | `getActiveBuyer()` bevorzugt den Sitzungs-Käufer | fällt auf Mock-Käufer zurück |
| Makler-Cockpit | `listOrgBuyers(orgId)` inkl. Meilensteinen | Mock-Makler Thomas Kühn |
| Bewertungs-Trigger | Bedingungen nur aus der DB, Versand per Resend, täglicher Cron | Stand aus dem Browser, **nie echter Versand** (nur Vorschau) |
| Mitkuration | `form_reports` (Org aus Sitzung) | Demo-Speicher |

`isDemoMode()` (`src/lib/demoMode.ts`): an, wenn `PAC_DEMO_MODE=true` oder Supabase nicht vollständig konfiguriert ist; schaltet Demo-Reset (DELETE) und Zeitreise frei.

---

## 3. Modul-Karte

| Bereich | Dateien |
|---|---|
| Auth | `src/lib/auth/{getUser,actions,invitations,inviteCode,displayName}.ts`, `src/app/auth/callback/route.ts`, Seiten `/login`, `/signup/broker`, `/signup/buyer` |
| Supabase-Clients | `src/lib/supabase/{server,browser,service,middleware}.ts` – `service` umgeht RLS, nur Server |
| Daten (echt) | `src/lib/data/{buyers,brokers,milestones,profile,submissions,address}.ts` |
| PII-Verschlüsselung | `src/lib/crypto.ts` (AES-256-GCM, versionierte Schlüssel `DATA_ENCRYPTION_KEY_Vn`) |
| Abrechnung | `src/lib/billing/*`, `/api/stripe/{checkout,portal,webhook}`, `/de/broker/billing` |
| DSGVO | `/de/dsgvo`, `/api/dsgvo/{export,delete,delete/cancel}`, Cron `/api/cron/data-delete` |
| Einladungen | `/de/broker/invitations`, `src/lib/email/templates/invitationEmail.ts` |
| Smart-Fill | Bookmarklet `public/bookmarklet.js`, `src/lib/portalRecipes.ts`, `/api/recipes/*`, `/api/portal-mapper`, `src/lib/recipeProposals/server.ts` |
| Bewertungs-Trigger | `src/lib/reputation/{trigger,state}.ts` (pur), `service.ts` (echt + Demo), `email.ts`; `/api/review-requests`, `/api/cron/review-trigger`; `ReviewTriggerPanel` |
| Mitkuration | `src/lib/curation/service.ts`; `/api/form-reports`; `ReportOutdatedButton`, `CuratorReportsPanel`, `CurationBackoffice` |
| Backoffice | `src/lib/auth/backoffice.ts` (HMAC-Sitzung, `BACKOFFICE_PASSWORD`), `/api/backoffice/session`, `/de/admin/{login,curation}`, Guard in `src/middleware.ts` + in der Seite |
| Demo-Speicher | `src/lib/demoStore/` (JSON-Datei lokal, Speicher auf Vercel) |
| Schema | `supabase/migrations/0001_init.sql` (Orgs, Profile, Meilensteine, Einreichungen, Audit, Recipes, DSGVO, Rate-Limits, RLS), `0002_storage.sql`, `0003_invitations_email.sql`, `0004_reputation_curation.sql` |

---

## 4. Vertrauensgrenzen und Invarianten

**Vertrauen:**
- Sitzung (Supabase-JWT) ist die einzige Quelle für Identität und `org_id` im echten Modus. Request-Felder wie `buyer`, `orgId` oder `reportedBy` werden dort ignoriert.
- `pac-active-buyer` ist frei setzbar – nur für Demo-Daten zulässig, nie für echte.
- Service-Client umgeht RLS: nur nach Sitzungsprüfung oder in Cron/Webhook/Backoffice verwenden.
- `CRON_SECRET` schützt beide Crons; `BACKOFFICE_PASSWORD` das Backoffice (Middleware **und** Seite prüfen, wegen CVE-2025-29927).

**Invarianten (bei Änderungen nicht brechen):**
1. **Trigger nur aus Server-Daten** im echten Modus. Client-Panel und Server nutzen dieselbe pure Funktion `evaluateReviewTrigger`.
2. **Höchstens eine Bewertungsanfrage je Käufer.** App-Ebene: Duplikat-Prüfung. DB-Ebene: `review_requests_one_per_buyer`.
3. **Demo-Modus verschickt nie echte E-Mails.**
4. **Höchstens eine offene Meldung je (Formular, Org).** DB-Ebene: `form_reports_one_open`. Bestätigung = +1 Punkt, Zurückweisung = 0, Entscheidung endgültig.
5. **Jede öffentliche Tabelle hat RLS.** Der Prüf-Bot kontrolliert das bei jeder Migration.
6. **Alte Migrationen nie editieren**, immer eine neue Datei `000N_*.sql`.
7. **Keine Emojis im UI** (Icons aus `src/components/icons.tsx`).

---

## 5. Domänenregeln (Kurzreferenz)

- **Käufertypen:** `ownUse`, `investment-self`, `investment-managed`. Meilenstein-Katalog in `src/lib/milestones.ts`. DB-Status `pending/in_progress/done/skipped` ↔ App `open/in_progress/done`.
- **Trigger:** „Eingezogen“ = `uebergabe` erledigt seit ≥ 7 Tagen (`buyer_milestones.completed_at`) **und** ≥ 5 erledigt **und** `buyer_profiles.ai_chat_first_used_at` gesetzt.
- **Mitkuration:** 48-h-SLA (nur Anzeige), Stufen 3/6/9 Punkte pro Quartal, Bestenliste über alle Orgs (Quartalsbeginn UTC).

---

## 6. Datenflüsse

**Meilenstein (echt):**
1. `InteractiveDashboard` → `saveMilestoneAction`
2. → `setMilestoneStatus`: Upsert, `completed_at = now()` bei `done`
3. Makler-Cockpit liest per RLS (`listOrgBuyers`).

**Bewertungsanfrage (Cron):**
1. Vercel Cron 09:17 UTC → `/api/cron/review-trigger`
2. → `runRealReviewTrigger`: Übergabe erledigt vor ≥ 7 Tagen
3. → je Käufer `processReal`:
   1. Duplikat-Prüfung
   2. Bewertung der Bedingungen
   3. Google-Link des Maklers (fehlt er: `no_review_url`)
   4. Resend-Versand
   5. Eintrag in `review_requests`

**Mitkuration:**
1. `POST /api/form-reports`: Org aus der Sitzung, sonst Demo
2. Formular wird als `under_review` angezeigt
3. Backoffice-`PATCH` → `resolveReport` (Demo-ID zuerst, dann echt).

---

## 7. Bekannte Schwachstellen (priorisiert)

| # | Schwere | Befund | Ort | Empfehlung |
|---|---|---|---|---|
| K1 | hoch | Next.js 14: verbleibende High/Critical-Advisories (RSC-DoS, Server Actions u. a.) erst ab Next ≥ 15 behoben | `package.json` | Major-Upgrade auf 15/16 (async `params` bereits umgesetzt), next-intl mitziehen; nur mit grünem Prüf-Bot |
| K2 | hoch (Betrieb) | Migration 0004 muss in Supabase eingespielt sein, sonst liefern Trigger/Mitkuration für echte Nutzer 503 | `supabase/migrations/0004_*` | Vor dem Deploy im Supabase-SQL-Editor ausführen |
| K3 | mittel | Prüf-Bot testet nur den Demo-Modus; echte Supabase-Abläufe (Login, RLS mit echten JWTs, Stripe-Webhook) sind ungetestet | `scripts/checker/` | Supabase CLI (`supabase start`) in CI oder ein Staging-Projekt mit Testnutzern |
| K4 | mittel | `recipeProposals` und Demo-Einreichungen liegen in `globalThis` → auf Vercel flüchtig, nicht instanzübergreifend | `src/lib/recipeProposals/server.ts`, `src/lib/submissions/server.ts` | Tabelle `recipe_proposals` existiert bereits – anbinden |
| K5 | mittel | Reputations-Kennzahlen (18 Bewertungen, Ø 4,9) sind Mock, auch für eingeloggte Makler; Kopfzeile zeigt Mock-Makler | `broker/reputation/page.tsx` | Kennzahlen aus `review_requests` + Google-Business-API; Makler aus Sitzung |
| K6 | mittel | `setMilestoneStatus` setzt `completed_at` bei jedem erneuten „done“ neu → 7-Tage-Frist startet nach Re-Toggle neu (konservativ, verzögert nur) | `src/lib/data/milestones.ts` | `completed_at` nur setzen, wenn bisher nicht `done` |
| K7 | niedrig | Chat-Modell `claude-sonnet-4-6` veraltet | `src/app/api/chat/route.ts` | aktuelle Modell-ID prüfen (Skill `claude-api`) |
| K8 | niedrig | Makler-Foto des Mock-Maklers extern (Unsplash) | `src/lib/mockData.ts` | lokales Asset |
| K9 | niedrig | Backoffice-Login-Drosselung im Speicher (je Instanz) | `src/app/api/backoffice/session/route.ts` | `rateLimit()` (DB-basiert) nutzen |
| K10 | Info | Fix-Bot braucht das Repo als Quelle der geplanten Aufgabe (sonst Push 403) | Routine-Einstellungen | siehe Status-Report |

**Bewusste Entscheidungen:**
- Demo-Modus bleibt ohne Login erreichbar (Vertrieb und Pitch).
- Meldungen von Käufern zählen für die Org ihres Maklers.
- Das Backoffice hat ein eigenes Passwort statt Supabase-Rolle, weil der Betreiber kein Org-Mitglied ist.

---

## 8. Bots

| | **Prüf-Bot** | **Fix-Bot** |
|---|---|---|
| Art | deterministisches Skript `npm run check` (`scripts/checker/run.mjs`) | geplante Claude-Session, täglich (Anweisung `docs/bots/fix-bot.md`) |
| Läuft | lokal; GitHub Actions `.github/workflows/checker.yml` (Push, PR, alle 6 h; geplante Läufe nur auf dem Standard-Branch) | Branch `claude/fix-bot`, rollierender PR; liefert `docs/bot-reports/JJJJ-MM-TT.{md,pdf}` |

**Stufen des Prüf-Bots:**
1. Lint
2. Typen
3. Vitest (`tests/unit/`)
4. Build
5. Statische Warnungen
6. **Schema:** alle Migrationen auf frischem Postgres mit Supabase-Stub (`supabase/test/supabase_stub.sql`) + RLS-Pflicht – nur mit `CHECKER_DATABASE_URL`, **leert die Datenbank**
7. **HTTP-Prüfungen im Demo-Modus** (`api-checks.mjs` + `feature-checks.mjs`)
8. **Browser-Strecken** (`e2e.mjs`)

**Bericht:** `reports/checker/latest.{json,md}`.

**Neue Prüfung:** `check(name, fn)` in `feature-checks.mjs`. Für jeden behobenen Fehler ist eine Regressionsprüfung Pflicht.

**Lokales Postgres** (Cloud-Session):
```bash
PGD=/var/tmp/pgdata; id postgres >/dev/null 2>&1 || useradd -m postgres; mkdir -p $PGD; chown postgres $PGD; chmod 700 $PGD
[ -f $PGD/PG_VERSION ] || su postgres -c "/usr/lib/postgresql/16/bin/initdb -D $PGD -A trust -U postgres"
su postgres -c "/usr/lib/postgresql/16/bin/pg_ctl -D $PGD -o '-p 5433 -k /tmp' -l $PGD/log start"
psql postgres://postgres@localhost:5433/postgres -c "create database pac_schema"
CHECKER_DATABASE_URL=postgres://postgres@localhost:5433/pac_schema npm run check
```

**Fallen:**
- Env-Variablen gelten nur in derselben Shell.
- Alte Server mit `pkill -f next-server` beenden: Ein alter Server liefert gelöschte Chunks aus, dann gibt es keine Hydration.
- `npm audit fix --omit=dev` entfernt Dev-Pakete, danach `npm install`.

---

## 9. Umgebungsvariablen (Auszug, vollständig in `.env.example`)

| Variable | Wirkung |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | echter Modus; fehlen sie → Demo-Modus |
| `DATA_ENCRYPTION_KEY_V1`, `DATA_ENCRYPTION_ACTIVE_VERSION` | PII-Verschlüsselung |
| `RESEND_API_KEY`, `EMAIL_FROM` | Einladungen + Bewertungsanfragen (ohne: nur protokolliert) |
| `STRIPE_*` | Abrechnung |
| `CRON_SECRET` | beide Crons (`data-delete`, `review-trigger`) |
| `BACKOFFICE_PASSWORD` | Backoffice (ohne: gesperrt) |
| `PAC_DEMO_MODE` | Demo-Modus erzwingen/abschalten |
| `ANTHROPIC_API_KEY` | KI-Chat (ohne: Demo-Antworten) |

---

## 10. Backlog (Empfehlung, mit Abnahmekriterien)

1. **Migration 0004 in Supabase einspielen, Env-Variablen setzen** – Betrieb.
   - **AK:** Ein eingeloggter Makler sieht im Reputations-Cockpit seine Käufer mit Trigger-Stand.
2. **Next.js 15/16** – K1.
   - **AK:** `npm audit --omit=dev` ohne High/Critical.
   - **AK:** Prüf-Bot grün.
3. **Echte Supabase-Tests** – K3.
   - **AK:** Login, RLS-Isolation zweier Orgs, Trigger-Cron mit Testdaten im CI.
4. **Recipe-Vorschläge in die DB** – K4.
5. **Echte Reputations-Kennzahlen** – K5.
6. **Kleinkram:** K6–K9.
7. **Danach:** Erinnerungs-Mails bei kritischen Fristen (Konzept: 2–3×/Woche), PDF-Field-Mapping, weitere Sprachen.
