# EP2 · Zentrale Turnierleitung beim Ortsturnier

**Version 0.2.4** · [Build 1163](https://github.com/hmiku9457-pixel/OnlineTournament/actions/runs/52120960296) · [Kurztest](ONLINE_ACCEPTANCE_TEST.md) · [Grundlagen und Spielnummern](ENTWICKLUNGSPAKET_1.md)

Eine Leitung bedient die Veranstaltung. Die zentrale Ansicht und die Einzelturnierleitung verwenden dieselben Personen, Tische und Spielnummern. Die lokale Zuschaueransicht läuft in einem weiteren Fenster des aktiven Browserprofils. Wer am zweiten Gerät den Stand verfolgen will, wählt **Veranstaltung ansehen**.

**Manuelle Abnahme:** Alle manuellen EP2-Nachtests wurden von der Turnierleitung erfolgreich abgeschlossen. Die Generalprobe bleibt ein separater Schritt.

## Vor dem ersten Aufruf

1. Beide Rechner online mit demselben Turnierkonto vorbereiten. Auf beiden den angezeigten Build prüfen. Warten, bis der Hinweis **Offline-Neustart noch nicht bereit** verschwunden ist. Einen Offline-Neustart mit Testdaten ausprobieren.
2. Auf dem Leitungsrechner die Veranstaltung öffnen. Tische, Sperren, Reservierungen und Kontingente im Hallenplan prüfen. Das Ersatzgerät bleibt in der Übersicht oder im Lesemodus.
3. Unter **Teilnehmer** die Einzelmeldungen und Doppelpartner prüfen. Bei gleicher Schreibweise nachfragen. **Unterschiedliche Spieler** erlaubt zwei Namensvettern, gleichzeitig zu spielen. Ungeklärte Gleichheit blockiert die zweite Zuweisung.
4. Über **Veranstaltung sichern** eine vollständige V2-Datei außerhalb des Rechners ablegen und prüfen, ob sie lesbar ist. Verbundene Änderungen können weitere Veranstaltungen einschließen. Die Datei enthält persönliche Daten und Codes und ist unverschlüsselt. Vertraulich aufbewahren.

## Im laufenden Turnier

Die angezeigte Tischnummer ist der Hallentisch für die Ansage. Beim Verlegen bleiben Spielnummer, Satzstand und Beginn erhalten. Eine Ergebnisvorschau gibt den Tisch noch nicht frei. Erst das bestätigte Endergebnis beendet die Begegnung. Nach einer Korrektur den Prüfhaken erneut setzen.

**Falsch zugeordnete Person.** Unter **Teilnehmer → Teilnehmer verknüpfen oder Zuordnung korrigieren** oder in der zentralen Leitung unter **Teilnehmer verknüpfen** beide Meldungen wählen. Der Dialog nennt bei einem Doppel auch die Paarung. Bei unterschiedlichen Schreibweisen ist eine manuelle Verknüpfung möglich. Für eine Trennung die konkrete Meldung als Person 1 wählen und **Meldung 1 lösen** verwenden. Die Lösung betrifft diese eine Position. Verbleibende Namensgleichheiten erneut prüfen.

Wenn zwei laufende Spiele anschließend dieselbe Person beanspruchen würden, bleibt der bisherige Stand bestehen. **Hallenplan öffnen** führt zu den betroffenen Tischen. Erst die tatsächliche Belegung klären. Ein reguläres Spiel abschließen oder eine falsche Zuweisung aufheben. Anschließend die Zuordnung erneut prüfen. Eine Korrektur ändert weder die Besetzung einer Begegnung noch gespielte Ergebnisse. Nach Spielbeginn bleiben Änderungen an den sportlichen Meldungen gesperrt.

## Den Leitungsrechner wechseln

| Situation | Vorgehen |
|---|---|
| Geplanter Wechsel mit Netz | Auf A Ergebnisvorschau bestätigen oder schließen und **Bearbeitung freigeben** wählen. Warten, bis A zur Übersicht wechselt. Auf B **Bearbeitung übernehmen** wählen und die letzte Spielnummer, Satzstände und Tische prüfen. Den Beamer im Browserprofil von B öffnen. |
| A ist ausgefallen, B hat Netz | B liest den letzten Serverstand. Die Sperre gilt bis zu 90 Sekunden seit ihrer letzten Verlängerung. Der Countdown ist eine Schätzung. Auch bei null entscheidet der Server erst nach **Bearbeitung übernehmen**. Fehlende Ergebnisse anhand der nummerierten Spielzettel mit Satzpunkten rekonstruieren. |
| Freigabe wurde nicht bestätigt | Auf A und B keine parallelen Eingaben machen. Den Sperrstatus erneut abgleichen. Eine verlorene Antwort kann eine bereits ausgeführte Freigabe betreffen. Nur auf dem Rechner mit bestätigter Übernahme weiterarbeiten. |
| Netz ist ausgefallen, A funktioniert | Auf A **Offline weiterarbeiten → Lokal fortfahren** wählen. Regelmäßig eine neue Datei extern sichern. B bleibt inaktiv. |
| Ohne Netz auf B wechseln | Auf A die letzte Datei inklusive offener Änderungen sichern und die Arbeit einstellen. Auf dem vorbereiteten B im ursprünglichen Konto **Offline weiterarbeiten → Lokal fortfahren** wählen. Unter **Turniersicherungen → Beim Import** den **Notfallwechsel im Offlinebetrieb** auswählen. Datei öffnen, **Nur hier weiterarbeiten** bestätigen und die Belegung vor der ersten Eingabe prüfen. |
| Lokale Änderungen oder abweichender Stand | Beide Fassungen separat sichern. Am aktiven Gerät den Abgleich prüfen. **Serverstand übernehmen** erst nach einem Vergleich mit Datei und Spielzetteln wählen. Bei unklarer Zuordnung vorerst auf Papier fortfahren. |

**Leitung beenden** stoppt die gemeinsame Tischsteuerung. Die Funktion ist bei belegten Tischen gesperrt. **Bearbeitung freigeben** ermöglicht den Gerätewechsel bei laufenden Spielen. Eine **unabhängige Kopie** erhält neue IDs und eignet sich für eine Übung.

### Grenzen der Wiederherstellung

Ohne vorbereitete Anwendung und passendes Kontoprofil lässt sich die Online-Veranstaltung ohne Netz nicht verlässlich fortsetzen. Zwei getrennte Geräte können sich offline gegenseitig nicht sperren. Die Leitung bestimmt deshalb genau ein schreibendes Gerät. Bei Netzrückkehr prüft der Abgleich Sperre, Belege und Ausgangsstand. Unterschiedliche Bearbeitungsstände werden nicht automatisch zusammengeführt.

Unter **Turniersicherungen → Automatische Wiederherstellungspunkte** lassen sich die letzten fünf Stände des jeweiligen Profils exportieren. Sie liegen auf demselben Gerät. Externe V2-Dateien und ausgefüllte Spielzettel bleiben für Geräteverlust erforderlich.

## Technische Nachweise

Der [Entwicklungsstand 90534306](https://github.com/hmiku9457-pixel/OnlineTournament/commit/90534306ee1ae511abef78cf42fa4cb7ca11ddb9) bestand [CI 1723](https://github.com/hmiku9457-pixel/OnlineTournament/actions/runs/52120306166). 740 Tests in 127 Dateien, Typprüfung, Build, Browser- und Datenbankprüfungen waren erfolgreich. Lint meldete 0 Fehler und 27 Warnungen. Build 1162 hatte dieselbe Warnungszahl. Der Produktionsaudit meldete keine bekannten Schwachstellen. Der [Veröffentlichungslauf für Build 1163](https://github.com/hmiku9457-pixel/OnlineTournament/actions/runs/52120960296) wiederholte die Prüfungen erfolgreich. Anschließend bestätigte der Workflow den veröffentlichten Commit, die Startseite, den Service Worker und die Erreichbarkeit aller Dateien aus dem Release-Manifest.

- **Automatisiert auf GitHub** · Die [Browserprobe](../scripts/ep2-browser.mjs) verwendet zwei getrennte Chromium-Profile, ein synthetisches Konto, die Anwendung auf einem Vite-Testserver und die echte SQL-Funktion in PostgreSQL. Die Tests steuern die Fachlogik teils direkt und prüfen den Gerätewechsel auch über die Oberfläche. Der separate [Offline-Test](../scripts/offline-browser-smoke.mjs) prüft den Produktionsbuild. Die isolierte Supabase-Instanz prüft Anmeldung, Kontentrennung, wiederholte Übertragung, atomare Ablehnung und Gerätewechsel.
- **Ergänzende lokale Simulation** · Mit simuliertem Browserspeicher liefen zweimal 36 Begegnungen und einmal 34 Begegnungen mit Gruppen, Schweizer System und K.-o. durch. Beim gemischten Lauf entsprachen 34 eindeutige Nummern genau 34 geprüften Ergebnissen. Eine separate Simulation mit nachgebildeten Serverantworten prüfte den Notfallimport bei sechs laufenden Spielen, den Neustart und einen doppelten Abgleich. Der Serverstand wurde im Modell genau einmal fortgeschrieben. Diese lokalen Proben gehören nicht zu den 740 automatisierten Tests.
- **Produktivdatenbank** · Die Migration `20261227140652_ep2_event_control.sql` wurde eingespielt. Erreichbarkeit, V2-Schemaversion, Funktionsstand und Zugriffsrechte wurden lesend geprüft. Die Abnahmespiele liefen ausschließlich mit Testdaten außerhalb des Produktivbetriebs.

| Fall | Geprüftes Verhalten und verbleibende Schritte |
|---|---|
| A01–A03 | Zuordnung im Stamm korrigieren, Neustart, Namensgleichheit, ausdrücklich verschiedene Personen, Trennung und Beibehaltung der Zuordnung über die Teilnehmer-ID. Beide Eingabemasken im Kurztest vergleichen. |
| A04–A05 | Abweisung kollidierender Belegungen, betroffene Spiele, veralteter Stand, Änderungsverlauf und unveränderte Ergebnisse. Den Wortlaut der Hinweise mit einer laufenden Partie prüfen. |
| A06 | Fehler innerhalb einer gemeinsamen Änderung und erneutes Öffnen des bisherigen Stands mit simulierter IndexedDB. Abbruch bei Bildung und Auflösung eines Doppels ließ in der lokalen Simulation Dokument und Journal unverändert. Ein physischer Stromausfall wurde nicht simuliert. |
| B01–B02 | Interner Platz und physischer Tisch, Verlegen, Aufheben, erneute Zuweisung und Einzelbetrieb. Tischnummer auf dem realen Beamer kontrollieren. |
| C01–C02 | Doppelte Freigabe nach Ergebniseingabe, Zuordnung zur Veranstaltung und getrennt behandelbare Konflikte. Der Wechsel zwischen den Leitungsansichten während einer verzögerten Leseantwort gab in der Simulation keine Sperre zurück. |
| C03–C04 | Verlorene Antworten, Sperrablauf, manueller Wechsel und Schutz vor erneuter Übernahme. Der Test verkürzt die Laufzeit in der Testdatenbank. Die Simulation prüfte die Verlängerung und das Warten bis zur manuellen Übernahme. Die echte Wartezeit auf zwei Geräten noch beobachten. |
| C05–C06 | Sechs belegte Tische, eine Partie vor der Freigabe und eine weitere vor dem Notfallwechsel abgeschlossen. Die Datei überträgt damit vier laufende Partien und einen offenen Speichervorgang. Voll belegte Halle zusätzlich in der lokalen V2-Probe. Dort scheiterten auch die Versuche mit fremdem Konto, eigenem offenen Vorgang, beschädigter Datei und abweichendem Ausgangsstand wie vorgesehen. Getrennte Kontoprofile, beschädigte Dateien und abweichende Stände werden separat geprüft. Den Offline-Import mit sechs weiterhin laufenden Partien auf den Einsatzgeräten wiederholen. |
| C07 | Sechs Sicherungsanlässe, fünf lesbare und exportierbare Stände. |
| D01–D03 | PostgreSQL prüft belegte, gesperrte und reservierte Tische, Kontingent, Namensgleichheit und zweiten Doppelpartner. Ablehnung der zweiten Teiländerung lässt auch erste Änderung und Beleg unverändert. |
| E01–E02 | Ergebnisvorschau und Korrektur, Einzel- und Sammelprüfung, Abschluss aller sechs Wettbewerbe, eindeutige Spielnummern, geprüfte Ergebnisse, V2-Validierung und erneutes Laden. |

Die sechs Tische und BO3 sind Testwerte. Die technischen Läufe ersetzen weder die Hallenprobe mit realen Geräten, Mikrofon und Spielzetteln noch die Einsatzfreigabe. Die spätere Testüberarbeitung ist von der hier beschriebenen EP2-Abnahme getrennt.
