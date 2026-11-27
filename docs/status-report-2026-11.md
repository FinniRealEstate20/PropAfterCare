# PropAfterCare – Wo wir stehen

> **Stand:** 27. November 2026 · Branch `claude/elegant-dirac-hsnhvv`
> **Für wen:** Gründer, Pilotmakler, Partner und Investoren. Ohne Programmierkenntnisse lesbar.
> **Technisches Gegenstück:** [`claude-analysis-context.md`](./claude-analysis-context.md)

---

## 1. Das Wichtigste in 60 Sekunden

PropAfterCare ist ein **Geschenk des Maklers an seine Käufer**. Nach dem Notartermin begleitet die App die Käufer durch alles, was nach dem Kauf ansteht: Behörden, Versorger, Versicherungen und Fristen (Pilotstadt Paderborn). Der Makler bekommt dafür ein Cockpit. Dort sieht er den Fortschritt seiner Käufer und sammelt **automatisch Google-Bewertungen**.

**Wo stehen wir?**

| | Stand |
|---|---|
| Was der Käufer sieht | **Fertig und vorführbar** – Begrüßung, Einrichtung, Fahrplan, 17 Formulare, KI-Assistent, Profil |
| Was der Makler sieht | **Fertig und vorführbar** – Kundenübersicht live, Bewertungs-Cockpit, Mitkuratoren-Programm |
| Bewertungs-Maschine | **Funktioniert** – verschickt die Bewertungsanfrage automatisch, sobald die Bedingungen erfüllt sind |
| Daten speichern | **Funktioniert** – Daten bleiben erhalten, wahlweise in einer Datei oder in einer echten Datenbank |
| Qualitätssicherung | **Zwei Bots wachen über das System** – einer prüft laufend alles, einer behebt Fehler und schlägt Verbesserungen vor |
| Echte Anmeldung für Käufer und Makler | **Fehlt noch** – der wichtigste offene Punkt vor einem echten Pilot |

**Kurz gesagt:** Für Vorführungen ist das Produkt reif. Für einen Pilot mit echten Käufern fehlen vor allem eine **echte Anmeldung**, ein paar **Zugangsdaten** (Datenbank, E-Mail) und eine **Datenschutz-Prüfung**.

---

## 2. Was in den letzten drei Arbeitsschritten dazugekommen ist

### Schritt 1 – Die zwei Kernversprechen sind jetzt echt
1. **Bewertungs-Maschine.** Bisher stand nur auf einer Folie, wie sie funktioniert. Jetzt prüft die App bei jedem Käufer drei Bedingungen:
   - Eingezogen vor mindestens 7 Tagen
   - Mindestens 5 Aufgaben erledigt
   - Den KI-Assistenten mindestens einmal genutzt

   Sind alle drei erfüllt, geht eine **persönliche E-Mail im Namen des Maklers** mit einem Bewertungs-Knopf raus. Der Makler sieht im Cockpit für jeden Käufer, was noch fehlt, und kann die E-Mail vorab ansehen.
2. **Mitkuratoren-Programm.** Käufer und Makler können melden, wenn ein Formular veraltet ist („Link geht nicht mehr“, „neue Version“ …). Das Formular wird dann als „In Prüfung“ markiert, bleibt aber nutzbar. Im Backoffice wird die Meldung bestätigt oder abgelehnt. Eine Bestätigung bringt dem Makler einen Punkt. Bei 3, 6 und 9 Punkten gibt es Belohnungen, dazu eine Bestenliste.

### Schritt 2 – Vom Vorführmodell zum belastbaren System
1. **Daten gehen nicht mehr verloren.** Vorher war bei jedem Neustart des Servers alles weg. Jetzt wird gespeichert: ohne Einrichtung in einer Datei, für den Pilot in einer echten Datenbank (Supabase/Postgres). Beides wurde getestet, auch mit Neustart.
2. **Das Backoffice ist passwortgeschützt.** Vorher konnte jeder mit dem Link Meldungen bestätigen. Jetzt braucht man ein Passwort. Nach mehreren Fehlversuchen wird kurz gesperrt, nach 12 Stunden muss man sich neu anmelden.
3. **Die Bewertungs-Maschine läuft von selbst.** Ein täglicher Durchlauf (jeden Morgen) prüft alle Käufer und verschickt fällige Anfragen. Pro Käufer geht **höchstens eine** Anfrage raus.
4. **Nebeneffekt: Der Live-Abgleich funktioniert jetzt wirklich.** Hakt ein Käufer auf seinem Handy etwas ab, sieht der Makler das im Cockpit auf seinem eigenen Rechner. Vorher klappte das nur in zwei Fenstern desselben Browsers.
5. **Schutz vor versehentlichem Löschen.** Der „Demo-Reset“-Knopf löscht nur noch im Demo-Modus. Sobald eine echte Datenbank angeschlossen ist, ist er wirkungslos.

### Schritt 3 – Zwei Bots, die das System bewachen

**Prüf-Bot – „der Kontrolleur“.** Er prüft das komplette System, ohne dass jemand daneben sitzen muss. Ein Durchlauf dauert etwa eine Minute und umfasst **41 Einzelprüfungen**:
- Ist der Code sauber und fehlerfrei übersetzbar?
- Stimmen die Rechenregeln? 18 gezielte Tests, z. B. „geht die Bewertungs-E-Mail wirklich erst nach genau 7 Tagen raus?“
- Funktionieren alle Seiten und Schnittstellen, mit Datei-Speicher **und** mit echter Datenbank?
- Überlebt alles einen Neustart?
- Ein simulierter Nutzer klickt im echten Browser die komplette Demo durch, auf zwei „Geräten“ gleichzeitig.
- Sind Sicherheitslücken in verwendeten Software-Bausteinen bekannt?

Er läuft auf GitHub automatisch bei jeder Änderung und alle 6 Stunden. Findet er Fehler, legt er auf GitHub eine Aufgabe (Issue) an.

**Fix-Bot – „der Handwerker“.** Eine KI-Sitzung (Claude), die **jeden Tag** startet:
1. Sie lässt den Prüf-Bot laufen.
2. Sie behebt gefundene Fehler an der Ursache. Prüfungen abschwächen ist ihr ausdrücklich verboten.
3. Sie analysiert das System auf Verbesserungsmöglichkeiten.
4. Sie schreibt einen **Bericht als PDF** mit priorisierten Vorschlägen.

Ihre Änderungen landen in einem eigenen Bereich (Branch `claude/fix-bot`) als **Vorschlag zur Übernahme (Pull Request)**. Übernommen wird nichts automatisch – **du entscheidest**.

**Erster echter Fund gleich beim ersten Lauf:** Der Prüf-Bot hat eine **kritische Sicherheitslücke** in der verwendeten Version des Web-Frameworks (Next.js) gemeldet. Wir haben nachgestellt, dass sich damit die Backoffice-Seite **ohne Passwort öffnen ließ**. Entscheidungen waren trotzdem geschützt, weil die Schnittstelle selbst prüft.
- Behoben durch ein Sicherheitsupdate plus eine zweite, unabhängige Passwortprüfung direkt auf der Seite.
- Der Angriff ist jetzt eine feste Prüfung im Prüf-Bot und kann nicht unbemerkt zurückkommen.

---

## 3. Ampel: Was funktioniert wirklich?

🟢 = funktioniert echt · 🟡 = funktioniert, aber mit Einschränkung · 🔴 = fehlt

| Bereich | Ampel | Erklärung |
|---|---|---|
| Startseite (Marketing) | 🟢 | Fertig, mit Promo-Animation, Gründer-Abschnitt, „Preis auf Anfrage“ |
| Käufer-Einrichtung und Fahrplan | 🟢 | 13 Aufgaben in 4 Phasen, passend zum Käufertyp (selbst nutzen / vermieten / verwalten lassen) |
| Formular-Bereich (17 Formulare Paderborn) | 🟡 | Daten werden vorausgefüllt und können kopiert werden, ein PDF wird erzeugt. **Aber:** Das PDF ist eine Quittung, nicht das ausgefüllte Original-Formular der Behörde |
| KI-Assistent | 🟡 | Mit API-Schlüssel antwortet die echte KI, ohne Schlüssel gibt es 4 vorbereitete Antworten. Die Antwortqualität wurde noch nicht systematisch geprüft |
| Adress-Vorschläge | 🟢 | Echte Daten (OpenStreetMap, OpenPLZ) |
| Makler-Kundenübersicht | 🟢 | Live, geräteübergreifend |
| Bewertungs-Maschine | 🟢 | Automatischer täglicher Lauf und manueller Knopf. **E-Mails gehen erst raus, wenn ein E-Mail-Dienst hinterlegt ist** – bis dahin werden sie nur protokolliert |
| Bewertungs-Kennzahlen (18 Bewertungen, Ø 4,9) | 🟡 | **Beispielzahlen.** Nur „Anfragen gesendet“ zählt echt mit |
| Mitkuratoren-Programm und Backoffice | 🟢 | Melden → prüfen → Punkte, passwortgeschützt |
| Daten speichern | 🟢 | Datei oder Datenbank, beides getestet |
| Automatische Qualitätsprüfung | 🟢 | Prüf-Bot (41 Prüfungen) auf GitHub und lokal; Fix-Bot täglich |
| Software-Aktualität | 🟡 | Kritische Lücke behoben. Einige weniger schwere Lücken (Überlastungs-Angriffe) sind nur mit dem großen Versionssprung auf Next.js 15/16 zu schließen – eingeplant |
| **Anmeldung für Käufer und Makler** | 🔴 | Gibt es noch nicht. Wer Käufer ist, wählt in der Demo ein Auswahlfeld |
| Mehrere Makler / echte Kundendaten | 🔴 | Aktuell 1 Beispiel-Makler und 3 Beispiel-Käufer |
| Willkommens- und Erinnerungs-E-Mails | 🔴 | Nur die Bewertungs-E-Mail ist gebaut |
| Anbindung an Makler-Software (CRM) | 🔴 | Käufer müssten im Pilot von Hand angelegt werden |
| Weitere Sprachen (Türkisch, Arabisch, Russisch) | 🔴 | Technisch vorbereitet, Texte fehlen |

---

## 4. Was es für einen echten Pilot noch braucht

### 4.1 Entscheidungen bzw. Zugänge von dir

| # | Was | Warum | Aufwand für dich |
|---|---|---|---|
| 1 | **Supabase-Projekt anlegen** (Region Frankfurt) und die Verbindungsdaten hinterlegen | Echte Datenbank und echte Anmeldung | ca. 15 Minuten |
| 2 | **E-Mail-Dienst Resend** einrichten, inklusive eigener Absender-Domain | Damit Bewertungs-E-Mails wirklich ankommen und nicht im Spam landen | ca. 30 Minuten (Domain-Einträge beim Hoster) |
| 3 | **Hosting festlegen** (Empfehlung: Vercel) | Der tägliche Bewertungs-Lauf ist für Vercel schon eingerichtet | ca. 15 Minuten |
| 4 | **Zwei Passwörter festlegen:** Backoffice und Cron-Schlüssel | Schutz des Backoffice und des automatischen Laufs | 2 Minuten |
| 5 | **Datenschutz-Prüfung** (Auftragsverarbeitungsverträge, Datenschutzerklärung) | Die App verarbeitet sensible Daten wie IBAN und Steuer-ID | extern, Anwalt oder Datenschutzbeauftragter |
| 6 | **Haftungsfrage KI und Formularauskünfte** juristisch klären | Wer haftet bei einer falschen Auskunft? | extern |

### 4.2 Was ich als Nächstes bauen sollte (Reihenfolge)

1. **Anmeldung per E-Mail-Link** für Käufer und Makler (braucht #1). Damit kann niemand mehr fremde Daten sehen oder ändern. Das ist **der wichtigste Baustein**.
2. **Umstieg auf Next.js 15/16**, um die restlichen Framework-Lücken zu schließen. Der Prüf-Bot sichert den Umstieg ab.
3. **Echte Käufer und Makler aus der Datenbank** statt Beispieldaten, plus ein einfaches Formular, mit dem der Makler einen neuen Käufer anlegt.
4. **Willkommens- und Erinnerungs-E-Mails** (Konzept: 2–3 Erinnerungen pro Woche bei kritischen Fristen).
5. **Echte Bewertungs-Kennzahlen** statt Beispielzahlen.
6. Danach: Original-Behördenformulare automatisch ausfüllen, CRM-Anbindung, weitere Sprachen.

---

## 5. Risiken – ehrlich benannt

| Risiko | Wie groß | Was wir dagegen tun |
|---|---|---|
| **Ohne Anmeldung kann jeder, der die Adresse kennt, Käufer-Daten im Makler-Cockpit sehen** | Hoch – aber nur relevant, sobald echte Daten drin sind | Nur Beispieldaten verwenden, bis die Anmeldung steht (Punkt 4.2.1) |
| Beispielzahlen (18 Bewertungen, 64 % Conversion) könnten in Gesprächen als echte Ergebnisse verstanden werden | Mittel | In Pitches klar als „Beispielrechnung“ kennzeichnen |
| Bewertungs-E-Mails landen im Spam | Mittel | Eigene Absender-Domain mit korrekten DNS-Einträgen (Punkt 4.1.2) |
| Formularangaben veralten (Gebühren, Links) | Mittel | Das Mitkuratoren-Programm ist genau dafür gebaut und läuft jetzt |
| Bekannte Lücken in der Framework-Version (Next.js 14) – vor allem Überlastungs-Angriffe | Mittel | Kritische Lücke geschlossen. Umstieg auf Next.js 15/16 als nächster Technik-Schritt. Der Prüf-Bot meldet neue Lücken automatisch |
| Datenschutz (IBAN, Steuer-ID, externe Dienste wie OpenStreetMap und Bilddienste) | Hoch für den Live-Betrieb | Prüfung vor dem Pilot (Punkt 4.1.5). IBAN und Steuer-ID liegen derzeit nur im Browser des Käufers |
| Der KI-Assistent gibt eine falsche Auskunft | Mittel | Schutzregeln sind eingebaut (keine Rechts- oder Steuerberatung). Eine systematische Prüfung der Antworten steht noch aus |

---

## 6. So führst du die Demo vor (5 Minuten)

1. **Käufer-Sicht:** `/de/welcome` → „Loslegen“ → Dashboard. Ein paar Aufgaben abhaken, darunter **„Übergabeprotokoll vorbereiten“** (das zählt als „eingezogen“). Insgesamt sollten mindestens 5 Aufgaben erledigt sein.
2. Einmal den **KI-Assistenten** fragen, z. B. „Welche Versicherungen brauche ich?“.
3. **Makler-Sicht** (am besten auf einem zweiten Gerät): `/de/broker` zeigt den Fortschritt live.
4. `/de/broker/reputation`: Bei Julia sind zwei von drei Bedingungen grün. **„+7 Tage“** klicken (Zeitreise, nur in der Demo) → „Bereit zum Versand“ → **„Mail-Vorschau“** zeigt die persönliche E-Mail → „Anfrage senden“.
5. **Mitkuration:** Auf einer Formularseite unten „Formular nicht aktuell?“ melden. Im Backoffice `/de/admin/curation` (Passwort nötig) bestätigen. Unter `/de/broker/curators` steigen dann Punkte und Rang.
6. Danach: **„Demo-Reset“** unten rechts.

---

## 7. Zahlen zum Projekt

- 14 Seiten, 10 Schnittstellen (APIs), rund 9.000 Zeilen Code
- 17 Formulare und 13 Aufgaben für Paderborn
- Datenbank-Schema: 7 Tabellen mit Zugriffsregeln, getestet auf PostgreSQL 16
- Qualitätsprüfungen (Code-Prüfung, Typprüfung, Produktions-Build) laufen ohne Fehler
- **41 automatische Prüfungen** (darunter 18 Unit-Tests und eine Browser-Strecke über zwei Geräte), alle bestanden
- Prüf-Bot auf GitHub: bei jeder Änderung und alle 6 Stunden (geplante Läufe starten, sobald der Branch in den Hauptzweig übernommen ist)

---

## 8. Kleines Glossar

| Begriff | Bedeutung |
|---|---|
| **Cockpit** | Die Ansicht für den Makler |
| **Meilenstein** | Eine Aufgabe im Fahrplan des Käufers (z. B. „Grunderwerbsteuer zahlen“) |
| **Trigger** | Die Regel, wann die Bewertungs-E-Mail rausgeht |
| **Cron / täglicher Lauf** | Ein automatischer Vorgang, der jeden Tag zur gleichen Zeit startet |
| **Backoffice** | Interner Bereich zum Prüfen gemeldeter Formulare |
| **Supabase** | Anbieter für Datenbank und Anmeldung (EU-Hosting möglich) |
| **Resend** | Dienst, der E-Mails zuverlässig zustellt |
| **Demo-Modus** | Vorführ-Einstellung mit Zeitreise und Reset; bei echter Datenbank automatisch aus |
| **Prüf-Bot** | Automatisches Prüfprogramm, das das ganze System durchtestet |
| **Fix-Bot** | Tägliche KI-Sitzung, die Fehler behebt und Verbesserungen vorschlägt |
| **Pull Request** | Ein Änderungsvorschlag, den du ansehen und annehmen oder ablehnen kannst |
| **Branch** | Ein separater Arbeitsbereich im Code, der den Hauptstand nicht verändert |
