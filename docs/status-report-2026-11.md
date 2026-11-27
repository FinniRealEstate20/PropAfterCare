# PropAfterCare – Wo wir stehen

> **Stand:** 27. November 2026 · Hauptzweig `claude/propaftercare-mvp-MVJBG`
> **Für wen:** Gründer, Pilotmakler, Partner, Investoren – ohne Programmierkenntnisse lesbar.
> **Technisches Gegenstück:** `docs/claude-analysis-context.md`

---

## 1. Das Wichtigste in 60 Sekunden

PropAfterCare ist ein **Geschenk des Maklers an seine Käufer**. Nach dem Notartermin begleitet die App die Käufer durch alles, was nach dem Kauf ansteht: Behörden, Versorger, Versicherungen und Fristen (Pilotstadt Paderborn). Der Makler bekommt ein Cockpit, sieht dort den Fortschritt seiner Käufer und sammelt **automatisch Google-Bewertungen**.

| | Stand |
|---|---|
| Käufer-Bereich | 🟢 Fertig: Einladung, Anmeldung per E-Mail-Link, Fahrplan, 17 Formulare mit Vorausfüllen, KI-Assistent, Profil |
| Makler-Bereich | 🟢 Fertig: Registrierung, Kunden-Einladungen, Kundenübersicht, Bewertungs-Cockpit, Mitkuratoren-Programm, Abo-Verwaltung |
| Datenbank & Datenschutz | 🟢 Echte Datenbank (Supabase) mit strikter Trennung je Maklerbüro, verschlüsselte Bankdaten/Steuer-ID, Datenexport und Löschung nach DSGVO |
| Bewertungs-Maschine | 🟢 Läuft automatisch. Braucht noch einen Einrichtungsschritt in der Datenbank (siehe 4.1) |
| Qualitätssicherung | 🟢 Zwei Bots: Einer prüft das System laufend, einer behebt Fehler und macht Vorschläge |
| Technik-Aktualität | 🟡 Kritische Lücke geschlossen. Ein großes Framework-Update steht an |

**Kurz gesagt:** Das Produkt ist weiter, als die älteren Dokumente vermuten lassen. Login, Mehrmandanten-Datenbank, Abrechnung und DSGVO-Funktionen sind gebaut. Für den Pilot fehlen vor allem **Einrichtungsschritte** (Datenbank-Update, Passwörter, E-Mail-Absender) und eine **rechtliche Prüfung**.

---

## 2. Was in dieser Arbeitsphase passiert ist

### Ein wichtiger Fund: zwei parallele Entwicklungsstände
Im Projekt gab es zwei getrennte Arbeitsstände.
- Auf dem **Hauptzweig** (`…MVJBG`, den Vercel anzeigt) waren Login, Datenbank, Stripe-Abrechnung und DSGVO-Funktionen schon fertig.
- Meine letzten Arbeiten lagen auf einem **älteren Nebenzweig**. Mein erster Status-Report beschrieb deshalb Login und Datenbank fälschlich als „fehlt noch“.

Darum warst du die Änderungen auf Vercel nicht sehen. **Alles ist jetzt auf den Hauptzweig übertragen**, und dieser Report beschreibt den echten Stand.

### Neu auf dem Hauptzweig
1. **Gründer-Bereich als Karussell.** Finn L. Wenzel und Co-Founder Patrick Hagedorn erscheinen nebeneinander, jeweils mit Foto und eigener Geschichte. Man wechselt per Wischen, Pfeilen oder Punkten.
2. **Bewertungs-Maschine.** Sobald ein Käufer
   - eingezogen ist (seit mindestens 7 Tagen),
   - mindestens 5 Aufgaben erledigt hat und
   - den KI-Assistenten einmal genutzt hat,

   schickt das System **automatisch** (täglich) eine persönliche E-Mail im Namen des Maklers mit Bewertungs-Knopf. Pro Käufer geht höchstens eine raus. Im Cockpit sieht der Makler für jeden Käufer, was noch fehlt, und kann die Anfrage auch sofort auslösen. In der Vorführ-Version gehen **nie** echte E-Mails raus.
3. **Mitkuratoren-Programm.** Käufer und Makler melden veraltete Formulare. Das Formular zeigt dann „In Prüfung“, bleibt aber nutzbar. Im **passwortgeschützten Backoffice** wird bestätigt oder abgelehnt. Eine Bestätigung bringt dem Makler-Büro einen Punkt, mit Belohnungen bei 3, 6 und 9 Punkten und einer Bestenliste über alle Büros.
4. **Fehler behoben:** Im echten Makler-Cockpit stand bei jedem Käufer 0 % Fortschritt, weil die erledigten Aufgaben nicht geladen wurden. Jetzt wird der echte Fortschritt angezeigt.
5. **Sicherheits-Update.** Die Prüfung hat eine **kritische Lücke** im Web-Framework gefunden: Unter bestimmten Umständen ließen sich geschützte Seiten ohne Anmeldung öffnen.
   - Geschlossen durch ein Update plus eine zweite, unabhängige Prüfung auf geschützten Seiten.
   - Der Angriff ist jetzt fester Teil der automatischen Prüfung.

### Die zwei Bots
**Prüf-Bot („der Kontrolleur“):** prüft das komplette System in rund 2 Minuten mit **35 Einzelprüfungen**.
- Ist der Code fehlerfrei?
- Stimmen die Rechenregeln? Z. B.: Geht die Bewertungs-Mail wirklich erst nach 7 Tagen raus?
- Lassen sich alle Datenbank-Änderungen sauber einspielen, und ist jede Tabelle gegen fremde Zugriffe geschützt?
- Funktionieren alle Seiten, und sind geschützte Bereiche wirklich zu?
- Ein simulierter Nutzer klickt die Demo im echten Browser durch, auch auf Handy-Größe.

Er läuft auf GitHub bei jeder Änderung und alle 6 Stunden. Findet er etwas, legt er eine Aufgabe (Issue) an.

**Fix-Bot („der Handwerker“):** eine KI-Sitzung, die täglich
1. den Prüf-Bot laufen lässt,
2. Fehler an der Ursache behebt (Prüfungen abschwächen ist ihm verboten),
3. Verbesserungen analysiert und
4. einen **PDF-Bericht** schreibt.

Seine Änderungen kommen als **Vorschlag zur Übernahme** – übernommen wird nichts automatisch, **du entscheidest**.

---

## 3. Ampel im Detail

| Bereich | Ampel | Erklärung |
|---|---|---|
| Startseite inkl. Gründer-Karussell | 🟢 | Live, auf Handy geprüft |
| Anmeldung & Einladungen | 🟢 | Makler registriert sich und lädt Käufer per Code oder E-Mail ein; Anmeldung per E-Mail-Link |
| Käufer-Fahrplan & Formulare | 🟢 | 13 Aufgaben in 4 Phasen, 17 Formulare, Vorausfüllen inkl. Browser-Helfer (Bookmarklet) für Behördenportale |
| KI-Assistent | 🟡 | Funktioniert; nutzt ein älteres KI-Modell, Antwortqualität noch nicht systematisch geprüft |
| Makler-Cockpit | 🟢 | Echte Käufer mit echtem Fortschritt (Fehler behoben) |
| Bewertungs-Maschine | 🟢 | Automatisch, mit Schutz gegen Mehrfach-Mails. **Voraussetzung:** Datenbank-Update (4.1) |
| Bewertungs-Kennzahlen (18 Bewertungen, Ø 4,9) | 🟡 | Noch **Beispielzahlen**, auch für echte Makler |
| Mitkuration & Backoffice | 🟢 | Melden → prüfen → Punkte, Backoffice mit Passwort |
| Abrechnung (Stripe) | 🟢 | Gebaut; Live-Schaltung braucht Stripe-Zugangsdaten |
| DSGVO (Export, Löschung) | 🟢 | Selbstbedienung für Nutzer, automatische Löschung nach Frist |
| KI-Vorschläge für Formular-Portale | 🟡 | Funktioniert, Vorschläge gehen bei einem Server-Neustart verloren |
| Automatische Qualitätsprüfung | 🟢 | Prüf-Bot auf GitHub; Fix-Bot eingerichtet, wartet auf einen Klick von dir (4.1) |
| Technik-Aktualität | 🟡 | Kritische Lücke geschlossen; weitere Lücken (Überlastungs-Angriffe) erst mit Next.js 15/16 |
| Weitere Sprachen | 🔴 | Vorbereitet, Texte fehlen |

---

## 4. Was für den Pilot noch zu tun ist

### 4.1 Einrichtung (von dir, jeweils wenige Minuten)

| # | Was | Warum |
|---|---|---|
| 1 | **Datenbank-Update 0004 in Supabase einspielen.** Datei `supabase/migrations/0004_reputation_curation.sql` im SQL-Editor ausführen | Ohne sie funktionieren Bewertungs-Maschine und Mitkuration nur in der Demo |
| 2 | In Vercel **`BACKOFFICE_PASSWORD`** (mind. 8 Zeichen) und **`CRON_SECRET`** setzen | Backoffice-Zugang und Schutz der täglichen Läufe |
| 3 | **E-Mail-Absender bei Resend** mit eigener Domain einrichten (`RESEND_API_KEY`, `EMAIL_FROM`) | Bewertungs- und Einladungs-Mails kommen an und landen nicht im Spam |
| 4 | Im Makler-Profil den **Google-Bewertungslink** hinterlegen | Ohne Link verschickt das System keine Bewertungsanfrage |
| 5 | **Fix-Bot freischalten:** Unter claude.ai → geplante Aufgaben → „PropAfterCare Fix-Bot“ das Repository `finnirealestate20/propaftercare` als Quelle hinzufügen, dann Bescheid geben | Der erste Testlauf hat alles geprüft, durfte aber nicht speichern (fehlende Freigabe). Der Bot ist bis dahin pausiert |
| 6 | In Vercel nachsehen, welcher Branch als **Production Branch** eingestellt ist (Settings → Git) | Sicherstellen, dass `…MVJBG` live geht |

### 4.2 Extern
- **Datenschutz-Prüfung** (Auftragsverarbeitung mit Supabase, Resend, Stripe, Anthropic; Datenschutzerklärung)
- **Haftung** bei Formular- und KI-Auskünften juristisch klären

### 4.3 Nächste Bauschritte (Empfehlung)
1. **Framework-Update auf Next.js 15/16.** Schließt die übrigen Lücken; der Prüf-Bot sichert den Umstieg ab.
2. **Echte Bewertungs-Kennzahlen** statt Beispielzahlen.
3. **Automatische Tests auch für eingeloggte Nutzer.** Heute prüft der Prüf-Bot die Demo; Login-Abläufe brauchen eine Test-Datenbank.
4. **Erinnerungs-Mails bei kritischen Fristen** (Konzept: 2–3× pro Woche).
5. KI-Vorschläge dauerhaft speichern, Original-Behördenformulare automatisch ausfüllen, weitere Sprachen.

---

## 5. Risiken – ehrlich benannt

| Risiko | Wie groß | Was wir dagegen tun |
|---|---|---|
| Ältere Framework-Version (Next.js 14) mit bekannten Überlastungs-Lücken | Mittel | Kritische Lücke geschlossen; Update auf 15/16 als nächster Technik-Schritt |
| Datenbank-Update 0004 wird beim Livegang vergessen | Mittel | Steht oben in 4.1; das Cockpit zeigt dann einen Hinweis statt abzustürzen |
| Beispielzahlen (18 Bewertungen, 64 % Conversion) werden als echte Ergebnisse verstanden | Mittel | In Pitches als „Beispielrechnung“ kennzeichnen |
| Bewertungs-Mails landen im Spam | Mittel | Eigene Absender-Domain mit DNS-Einträgen |
| Veraltete Formularangaben | Mittel | Mitkuratoren-Programm ist live |
| Datenschutz und Haftung | Hoch für Live-Betrieb | Externe Prüfung vor dem Pilot |

---

## 6. Demo in 5 Minuten (ohne Login)

1. **Startseite:** im Gründer-Bereich zwischen Finn und Patrick wischen.
2. **Käufer-Sicht:** `/de/milestones` – Aufgaben abhaken, darunter **„Übergabeprotokoll vorbereiten“**. Insgesamt sollten mindestens 5 erledigt sein.
3. **KI-Assistent** (`/de/chat`) einmal etwas fragen.
4. **Makler-Sicht:** `/de/broker/reputation`
   1. „+7 Tage“ klicken (Zeitreise, nur Demo) → „Bereit zum Versand“.
   2. „Mail-Vorschau“ ansehen.
   3. „Anfrage senden“.
5. **Mitkuration:**
   1. Auf einer Formularseite unten „Formular nicht aktuell?“ melden.
   2. `/de/admin/curation` (Passwort) → bestätigen.
   3. `/de/broker/curators` → Punkte steigen.
6. **„Demo-Reset“** unten rechts.

---

## 7. Zahlen

- 22 Seiten, 23 Schnittstellen, rund 15.400 Zeilen Code, 4 Datenbank-Migrationen
- **35 automatische Prüfungen**, alle bestanden (darunter 18 Unit-Tests der Kernlogik und 7 Prüfungen im echten Browser)
- Datenbank: 13 Tabellen, alle mit Zugriffsschutz je Maklerbüro

---

## 8. Glossar

| Begriff | Bedeutung |
|---|---|
| **Branch / Zweig** | Ein separater Arbeitsstand im Code; der Hauptzweig ist das, was live geht |
| **Supabase** | Anbieter für Datenbank und Anmeldung (EU-Hosting möglich) |
| **Migration** | Eine Änderung am Aufbau der Datenbank, die einmal eingespielt werden muss |
| **Cron / täglicher Lauf** | Ein automatischer Vorgang zu fester Uhrzeit |
| **Backoffice** | Interner Bereich zum Prüfen gemeldeter Formulare |
| **Prüf-Bot / Fix-Bot** | Automatisches Prüfprogramm / tägliche KI-Sitzung, die Fehler behebt und Verbesserungen vorschlägt |
| **Pull Request** | Ein Änderungsvorschlag, den du annimmst oder ablehnst |
| **Demo-Modus** | Vorführ-Version ohne Login mit Beispiel-Käufern; verschickt nie echte E-Mails |
