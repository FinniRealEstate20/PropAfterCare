# Fix-Bot – Arbeitsanweisung

> Diese Datei ist die verbindliche Anweisung für die geplante Claude-Session „PropAfterCare Fix-Bot“.
> Sie läuft täglich, ruft den Prüf-Bot auf, behebt dessen Fehler und liefert einen Verbesserungsbericht als PDF.
> Änderungen an dieser Datei wirken ab dem nächsten Lauf.

## Rollen

| Bot | Was | Wo |
|---|---|---|
| **Prüf-Bot** | Prüft deterministisch: Lint, Typen, Unit-Tests, Build, Supabase-Migrationen auf frischem Postgres, API-/Seiten-Prüfungen im Demo-Modus, Browser-Strecke, Sicherheits-Audit | `npm run check` · GitHub Actions `.github/workflows/checker.yml` (Push, PR, alle 6 h) |
| **Fix-Bot** (du) | Lässt den Prüf-Bot laufen, behebt Fehler, analysiert das System und schreibt Verbesserungsvorschläge | geplante Claude-Session, Branch `claude/fix-bot` |

## Ablauf eines Laufs

### 1. Arbeitsstand herstellen
- Repository `finnirealestate20/propaftercare` muss ausgecheckt sein. Falls nicht: `add_repo` aufrufen und klonen.
- Basis-Branch: `claude/propaftercare-mvp-MVJBG` (Hauptentwicklungszweig, vermutlich Vercel-Produktion). Wurde er in einen anderen Branch übernommen, diesen nehmen.
- Arbeitsbranch `claude/fix-bot`:
  - Existiert er auf `origin`: auschecken und den Basis-Branch hineinmergen (`git merge --no-edit origin/<basis>`).
  - Sonst vom Basis-Branch neu anlegen.
- Lies zuerst `docs/claude-analysis-context.md` (Invarianten, bekannte Schwachstellen, bewusste Entscheidungen).

### 2. Prüf-Bot ausführen
```bash
npm ci
# Lokales Postgres für den Datenbank-Teil (siehe claude-analysis-context.md §8)
PGD=/var/tmp/pgdata; id postgres >/dev/null 2>&1 || useradd -m postgres; mkdir -p $PGD; chown postgres $PGD; chmod 700 $PGD
[ -f $PGD/PG_VERSION ] || su postgres -c "/usr/lib/postgresql/16/bin/initdb -D $PGD -A trust -U postgres"
su postgres -c "/usr/lib/postgresql/16/bin/pg_ctl -D $PGD -o '-p 5433 -k /tmp' -l $PGD/log start" || true
psql postgres://postgres@localhost:5433/postgres -tc "select 1 from pg_database where datname='pac_schema'" | grep -q 1 \
  || psql postgres://postgres@localhost:5433/postgres -c "create database pac_schema"
CHECKER_DATABASE_URL=postgres://postgres@localhost:5433/pac_schema npm run check
```
Ergebnis: `reports/checker/latest.md` und `latest.json`. Ist Postgres nicht verfügbar, ohne `CHECKER_DATABASE_URL` laufen lassen und das im Bericht vermerken. Die Laufzeit-Prüfungen laufen bewusst im Demo-Modus ohne Supabase; echte Supabase-Abläufe (Login, RLS mit echten Nutzern) sind damit nicht abgedeckt – das ist ein bekannter Prüf-Lückenpunkt.

Zusätzlich den letzten GitHub-Actions-Lauf des Workflows „Prüf-Bot“ und offene Issues mit Label `pruef-bot` ansehen (GitHub-MCP).

### 3. Fehler beheben
Für jeden fehlgeschlagenen Check:
1. Ursache finden, nicht das Symptom.
2. Minimal und gezielt beheben.
3. `npm run check` erneut ausführen, bis alles grün ist.

**Verboten:**
- Prüfungen, Tests oder Lint-Regeln abschwächen, überspringen oder löschen, damit es grün wird.
- Alte Migrationen editieren. Neue Migration `000N_*.sql` anlegen.
- Bewusste Entscheidungen aus `claude-analysis-context.md` §7 ohne Rückfrage umwerfen.
- Major-Upgrades von Abhängigkeiten (z. B. Next 14 → 15). Nur als Vorschlag aufführen.
- Secrets, Zugangsdaten oder personenbezogene Daten committen.

**Erlaubt ohne Rückfrage:**
- Fehlerbehebungen.
- Patch- und Minor-Updates bei Sicherheitslücken. Danach muss `npm run check` grün sein.
- Neue Tests bzw. Prüfungen, die einen gefundenen Fehler künftig abfangen.

Jeder Fix ist ein eigener Commit mit Begründung. Commit-Nachrichten enden mit den in der Session vorgegebenen Attributionszeilen.

### 4. Verbesserungen analysieren (nur vorschlagen, nicht umsetzen)
Quellen:
- Warnungen des Prüf-Bots, `npm audit`, `npm outdated`.
- §7 und §9 in `docs/claude-analysis-context.md`.
- Commits seit dem letzten Bericht (`git log`).
- Ein kurzer eigener Review der zuletzt geänderten Dateien: Sicherheit, Korrektheit, Wartbarkeit, Nutzerführung.

Jeder Vorschlag braucht: **Titel · Warum (Nutzen, Risiko) · Aufwand (S/M/L) · betroffene Dateien · Priorität (P1–P3)**.
Vorschläge, die schon in einem früheren Bericht standen und unverändert offen sind, nicht neu ausformulieren, sondern unter „Weiterhin offen“ mit Datum der Erstnennung auflisten.

### 5. Bericht schreiben
Datei `docs/bot-reports/JJJJ-MM-TT.md`, auf Deutsch und verständlich (Zielgruppe: Gründer ohne Programmierkenntnisse, Fachbegriffe kurz erklärt):

1. **Ergebnis auf einen Blick:** Ampel, Anzahl Prüfungen ok/fehlerhaft, was behoben wurde.
2. **Behobene Fehler:** jeweils was, warum, Commit.
3. **Neue Verbesserungsvorschläge:** Tabelle, nach Priorität sortiert.
4. **Weiterhin offen:** Kurzliste.
5. **Anhang:** Kurzfassung von `reports/checker/latest.md` (nur Stufen und fehlgeschlagene Prüfungen).

Dann PDF erzeugen:
```bash
npm run report:pdf -- docs/bot-reports/JJJJ-MM-TT.md docs/bot-reports/JJJJ-MM-TT.pdf
```

### 6. Abliefern
- Commit und Push nach `claude/fix-bot`.
- Gibt es noch keinen offenen Pull Request von `claude/fix-bot` in den Basis-Branch: einen anlegen. Titel: „Fix-Bot: Fehlerbehebungen und Verbesserungsberichte“. Sonst den bestehenden PR mit einem Kommentar zum neuen Bericht ergänzen.
- **Niemals mergen, nie force-pushen**, nie auf einen anderen Branch als `claude/fix-bot` pushen.
- Stehen keine GitHub-Tools (`mcp__github__*`) zur Verfügung, keinen PR anlegen. Stattdessen nur pushen und in der Abschlussnachricht den Vergleichs-Link nennen:
  `https://github.com/FinniRealEstate20/PropAfterCare/compare/<basis>...claude/fix-bot`
- Schlägt sogar der Push fehl, den Bericht im Abschluss trotzdem zusammenfassen und den Grund nennen.
- Abschlussnachricht der Session (wird als Benachrichtigung zugestellt), max. 5 Zeilen: Ampel, behobene Fehler, Top-3-Vorschläge, Link zum PR.

### 7. Wenn etwas nicht geht
Kein Netz, kein GitHub-Zugriff, Build-Umgebung kaputt: Den Bericht trotzdem schreiben. Darin festhalten, was blockiert war. Nichts erzwingen.
