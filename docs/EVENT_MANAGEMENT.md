# Veranstaltungsplanung und zentrale Turnierleitung

## Betrieb ab 0.2.4

Die [Anleitung zur Veranstaltungsleitung](ENTWICKLUNGSPAKET_2.md) beschreibt den gemeinsamen Teilnehmerstamm, die tatsächlichen Hallentische und die Übernahme auf dem Ersatzgerät. Nach dem Start bleiben Identitätskorrekturen möglich. Sie verändern keine sportlichen Ergebnisse. Für einen Gerätewechsel bei laufenden Spielen **Bearbeitung freigeben** wählen.

Unter **Veranstaltungen** lassen sich leere Spieltage anlegen, Turniere hinzufügen und die zentrale Leitung öffnen. Nach der Anmeldung erfolgt der Abgleich automatisch. Ein Einzelturnier besitzt eine implizite Veranstaltung. Für die Zuordnung gelten die [Regeln zum Nummernkreis](ENTWICKLUNGSPAKET_1.md). Während der Leitung lassen sich Wettbewerbe hinzufügen und freie Tische ergänzen. Ein Wechsel darf keine bestehende Belegung oder verbindliche Spielnummer verletzen. Quelle und Ziel werden auch nach einer Offline-Verschiebung zusammen abgeglichen.

Die einzeilige Ergebniseingabe ist erst nach der ausdrücklichen Endergebnisbestätigung verbindlich. In der gemeinsamen und der einzelnen Abschlusskontrolle ist eine Sammelbestätigung mit zusätzlichem Bestätigungsdialog möglich. Die Prüfung umfasst genau die angezeigten Begegnungen; Änderungen am Ergebnisstand machen den Dialog ungültig.

## Historische Entwicklungsschritte

Die früheren Angaben zur getrennten Speicherung und Auswahl des Arbeitsbereichs sind durch die gemeinsame Übersicht abgelöst.

## Schritt 1 – Tagesübersicht
Lokale Turniere und gespeicherte Entwürfe, optional angemeldete Online-Turniere über die bestehende eigentümergebundene Lese-API. Auswahl pro Spieltag und Wettbewerb, Phasenzeitachse, Pausen, geplante Flächenkontingente, Kapazitätswarnung. Keine Mutation bestehender Turniere. Planwerte sind keine Live-Prognose; Entwürfe sind keine steuerbaren Turniere. Namensgleiche Entwürfe und Turniere nicht versehentlich doppelt zählen.

## Schritt 2 – Veranstaltung als gespeicherte Einheit
Eigene ID, Name, Zeitraum, verknüpfte Wettbewerbs-IDs und Speicherart. Keine automatische Gruppierung nur nach Datum. Bestehende Turniere bleiben unabhängig; Zuordnung ohne Neuanlage. Gemeinsamer Hallenplan mit stabilen physischen Tisch-IDs, festen Kontingenten und flexiblem Pool; Tischkontingente je Wettbewerb begrenzen. Lokale und Online-Veranstaltungen benötigen getrennte konsistente Speichergrenzen; keine stille Mischung von Schreibpfaden.

## Schritt 3 – Zentrale Leitung
Eine turnierübergreifende Queue mit Wettbewerb, Phase, Wartezeit und Priorität. Ein physischer Tisch kann genau eine aktive Begegnung haben; Ergebnisdialog wird im Kontext der Originalbegegnung geöffnet. Freigaben, Pausen und einzelne Turniere bleiben getrennt. Sportlich gültige Bereitschaft bleibt Aufgabe der Turnierengine. Teilnehmerüberschneidungen: explizite gemeinsame Personenidentitäten, insbesondere bei Doppeln; Namensgleichheit nur Warnung, keine automatische Zusammenführung. Atomare Reservierung und Spielstart, keine clientseitige Doppelbelegung. Online benötigt eine eigene Veranstaltungs-Lease und transaktionale globale Belegung, keine parallelen isolierten Workspaces als vermeintliche Sicherheit.

## Schritt 4 – Live-Zeitplanung
Verspätungen und erwartete Endzeiten neu prognostizieren. Konflikte bei Flächen und gemeinsamen Personen zeigen, Änderungen nur bewusst bestätigen. Hallenansicht, Aushang, Gesamtstatus und Generalprobe mit sechs Wettbewerben, parallelen Starts, Pausen, Ausfällen und Wechsel der Tischkontingente. Keine Produktion ohne entsprechende Abnahme.

## Implementierter Zwischenstand – Veranstaltung und Startzeiten
Veranstaltungen speichern Namen, Mitglieds-IDs, Speicherart und Flächenzahl in separater browserlokaler IndexedDB (Online-Zuordnungen kontogebunden). Keine Turnierkopie. Zentraler Plan mit Startzeitvorschau und expliziter Übernahme je nicht gestartetem Turnier am vorhandenen Starttag. Automatische Siegerehrungen werden nachgeführt; manuelle Termine und feste Pausen bleiben absolut, Konflikte verhindern die Übernahme. Online-Schreibvorgang verwendet bestehende eigentümergebundene RPCs, Lease, Revisionsvergleich und dauerhaften Outbox-Beleg. Keine gemeinsame Cloud-Veranstaltung, keine atomare Änderung mehrerer Online-Turniere oder gemeinsame Tischreservierung. Online-Ansichten bei Bedarf durch Öffnen des Einzelturnier-Arbeitsbereichs aktualisieren. Veranstaltungszuordnungen sind nicht Teil vorhandener Turnier-JSON-Sicherungen.

## Kompakte Zeitplanung
Die Tagesübersicht konzentriert sich auf Wettbewerbe, Start- und Endzeiten. Die additive Flächenbedarfsanzeige und ihre Kapazitätswarnungen sind aus der Oberfläche entfernt; bestehende Kapazitätswerte bleiben unverändert gespeichert. Der tatsächliche gemeinsame Tischpool wird erst im Veranstaltungs-Floorplan berücksichtigt.

## Gemeinsamer Hallenplan – Konfiguration
Ein physischer Tischpool je Veranstaltung (1–200 Tische), eigener Rasterplan mit vorhandenen Layout-Werkzeugen, optionaler Import eines bestehenden Wettbewerbsplans, feste exklusive Reservierungen oder frei teilbarer Pool und Sperren. Pro Wettbewerb gilt eine zusätzliche Obergrenze; sie erhöht dessen vorhandene konfigurierte Tischanzahl nicht. Speicherung in derselben revisionsgeprüften browserlokalen Veranstaltungsdatei. Entfernen eines Wettbewerbs gibt dessen Reservierungen frei. Bestehende Turniere und deren lokale Tischnummern werden nicht verändert. Diese Konfiguration ist noch keine Live-Zuweisung und wird von den Einzelturnierleitungen noch nicht erzwungen. Keine gemeldete tatsächliche Belegung; unbekannte Belegung nicht als frei darstellen.


## Lokaler Live-Testbetrieb (Phasen 15–17)
- Die zentrale Leitung wird ausdrücklich aktiviert. Sie benötigt einen gespeicherten Hallenplan und vollständig verfügbare lokale Wettbewerbe ohne alte aktive Tischzuweisungen.
- Physische Tischnummern sind unabhängig von den internen Tischslots der Engine. Die physische Zuordnung wird zusammen mit dem bestehenden Laufzeitdatensatz und Audit gespeichert; der bestehende lokale IndexedDB-Revisionsschutz weist konkurrierende Schreibvorgänge ab. Einzelturniere dürfen während der aktiven Leitung keine neuen Tische zuweisen oder verlegen. Die Einzelansicht zeigt weiterhin interne Slotnummern.
- Warteschlange, explizite manuelle und Drag-and-Drop-Zuweisung, prioritätsbasierte automatische Zuweisung, Kontingent- und Reservierungsprüfung, Live-Belegung, Ergebnisdialog und Abschlusskontrolle nutzen die bestehende Engine. Keine automatische Turnierfreigabe. Unbekannte oder widersprüchliche Belegung sperrt neue Zuweisungen.
- Personenidentitäten werden ausdrücklich über stabile turnierbezogene Teilnehmer-IDs und Doppelpartnerpositionen verknüpft. Gleichnamigkeit ist keine automatische Identitätszusammenführung; ungeklärte gleichnamige Einträge blockieren gleichzeitige Zuweisung. Unterschiedliche Schreibweisen müssen manuell erkannt werden. Mannschaftsroster fehlen; deren individuelle Konflikte sind manuell zu prüfen.
- Die Warteschlange ist auch im Hallenplan verfügbar. Bei aktiver Leitung bleiben belegte Tische und laufende Spiele geschützt. Die Schaltfläche zum Beenden zeigt die Zahl der noch aufzulösenden Zuweisungen.
- Im Konto ist die Veranstaltung die Einheit für die Bearbeitungssperre. Andere Geräte können im Lesemodus zuschauen. Die Sicherung enthält Hallenplan, Nummernkreis und gegebenenfalls den aktiven Leitungsstand.

### Geführter Namensabgleich
Beim Aktivieren beziehungsweise Öffnen der zentralen Leitung werden offene Namensgleichheiten automatisch als Vergleich angezeigt, sofern keine Spiele laufen. Die Turnierleitung bestätigt dieselbe Person oder unterschiedliche Spieler. Doppelpartner werden mit ihrem Wettbewerb und Doppelteam angezeigt. Nach jeder Antwort werden verbleibende Vergleiche neu berechnet; voneinander unabhängige Identitäten gelten nicht ohne ausdrückliche Bestätigung als verschieden. Frühere Verknüpfungen werden weiter berücksichtigt, alte bloß unterschiedliche IDs ohne gespeicherte Negativentscheidung bei Namensgleichheit erneut geprüft. Überspringen ist möglich, die vorsorgliche Konfliktsperre bleibt bestehen. Manuelle Zuordnung abweichender Schreibweisen bleibt verfügbar. Beim Beenden übernimmt die Veranstaltung die bestätigten Beziehungen. Beim Neustart gelten sie für unveränderte Personen weiter. Neue oder geänderte Einträge werden erneut geprüft.

### Eindeutige Testteilnehmer
Neue Veranstaltungstestkopien ersetzen alle kopierten Teilnehmernamen durch eindeutige Testnamen (Einzelspieler, beide Doppelpartner, Mannschaften). Teilnehmerzahl, Paarstruktur und Planung bleiben unverändert. Namen werden gegen den gesamten lokalen Katalog reserviert. Die Testspieler-Erzeugung im Wizard verwendet pro Generierung einen eigenen Namensraum. Bereits vorhandene Turniere und frühere Testkopien werden nicht automatisch umbenannt. Echte Namensgleichheiten im Original bleiben weiterhin Gegenstand des geführten Namensabgleichs.

### Löschen und Rücknavigation
Lokale Einzelturniere werden nach Texteingabe gelöscht, sofern keine Veranstaltungszuordnung oder aktive zentrale Leitung besteht. Das Löschen einer Veranstaltung entfernt standardmäßig nur ihren Datensatz; auf ausdrückliche Auswahl können ihre lokalen Wettbewerbe mitsamt den zugehörigen Engine-Daten entfernt werden. Andere Veranstaltungen und exportierte Sicherungsdateien bleiben erhalten. Die Veranstaltungs- und Turnierdatenbanken sind getrennt: eine unterbrochene gemeinsame Löschung kann nicht datenbankübergreifend atomar sein; der Fehler wird angezeigt, verbliebene Turniere bleiben im lokalen Katalog. Online-Turniere werden weiterhin archiviert, nicht endgültig gelöscht. Die URL speichert den Veranstaltungsreiter und Rücklinks aus der zentralen Leitung führen zurück in diesen Reiter.

### Tischzuweisung aus Einzelturnieren
Bei aktiver lokaler Veranstaltungsleitung verwenden Einzelturnierleitung und zentrale Leitung denselben physischen Tischpool. Karten- und Planansicht zeigen die gemeinsame Hallenanordnung; Fremdbelegungen und Reservierungen sind nicht auswählbar. Manuelle und automatische Zuweisung sowie Tischwechsel prüfen den gemeinsamen Belegungsstand; der interne Engine-Slot bleibt beim physischen Tischwechsel erhalten. Tischsperren werden weiterhin ausschließlich in der Hallenverwaltung konfiguriert. Einzelturniere ohne aktive zentrale Leitung arbeiten wie bisher mit ihren eigenen Tischen.


## Live-Prognose, Zuschaueransicht und Teilnehmerverwaltung (18–19)
- Der ursprüngliche Ablaufplan bleibt als grauer Balken erhalten. Die blaue Prognose simuliert offene Phasen mit der vorhandenen Dauerabschätzung, exklusiven Reservierungen, gemeinsamem Pool, Kontingenten und Wettbewerbsprioritäten. Laufende Änderungen werden ereignisgesteuert und spätestens alle 15 Sekunden neu berechnet. Ist-Start und (ab dieser Version erfasstes) Ist-Ende stammen aus der Phasenhistorie. Eine ungeplante Pause ohne Fortsetzungstermin erzeugt keine erfundene Endzeit. Zukünftige Zwischenpausen werden näherungsweise eingerechnet, nicht als exakte Runden-/Spielersimulation. Überschneidungen gemeinsamer oder namensgleicher Teilnehmer sind Hinweise, keine sichere Vorhersage einzelner Paarungen. Die tatsächliche Zuweisung prüft weiterhin alle Konflikte. Ungeplante Freigabezeit und künftige Spielzeit bleiben Schätzungen. Startzeiten ungestarteter Wettbewerbe werden nur nach expliziter Übernahme geändert.
- Die lokale Zuschaueransicht unter /live/event/:id zeigt Wettbewerbsfortschritt, Hallenbelegung, laufende und wartende Begegnungen, Links zu Tabellen/Turnierbäumen. Sie zeigt weder Spielercodes noch Verwaltungsaktionen; sie ist nur im selben Browserprofil verfügbar, keine Veröffentlichung im Internet. Bei unklarer Belegung wird nicht behauptet, Tische seien frei.
- In der zentralen Leitung steht pro Wettbewerb ein Teilnehmermodal mit Suche, Meldungen, laufendem Tisch, Nachmeldung und Bearbeitung vor Start, bestätigtem Rückzug und zulässiger Wiederaufnahme zur Verfügung. Sportliche Regeln bleiben Aufgabe der bestehenden Einzelturnierengine.
- Die zentrale und individuelle Leitung dürfen beide dieselben physischen Tische zuweisen; ältere Abschnitte dieses Dokuments, die von einer Sperre sprechen, beschreiben den früheren Stand.

## Veranstaltungssicherung (21)
Eine lokale JSON-Datei sichert den Veranstaltungsdatensatz, alle zugeordneten Turnier-Snapshots, aktive Tischzuweisungen, Personenverknüpfungen, Prioritäten und Hallenregeln. Vorhandene IDs werden nicht überschrieben; fremde, doppelte und unvollständige Mitglieder werden abgewiesen. Die kanonische Wiederherstellung aller Turniere und der Leitungsdaten ist ein gemeinsamer CAS-Commit mit Wiederherstellungsjournal. Die getrennte Veranstaltungsdatenbank wird danach idempotent befüllt. Falls dieser zweite Schritt unterbrochen wird, erscheint unter Turniersicherungen die Fortsetzungsfunktion. Die Datei enthält vertrauliche personenbezogene Meldungen und Codes; nicht veröffentlichen. Einzelne Turnier-Backups ersetzen keine Veranstaltungssicherung.

## Lokale Generalprobe (20)
Automatisierte Tests prüfen sechs parallel gestartete Wettbewerbe, exklusiv reservierte/gesperrte Tische, Kontingente, Personenkonflikte, Rückzüge, Pausen, Ergebnisabschluss, Freigaben, Rücknavigation, Zuschaueransicht, Live-Prognose und Wiederherstellung in einem frischen Browser. Eine echte Veranstaltung mit realen Geräten, Teilnehmern und Ablaufzeiten muss zusätzlich pilotiert werden. Automatisierter Testbetrieb ist keine Produktionsfreigabe.
