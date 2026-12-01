# Veranstaltungsplanung und zentrale Turnierleitung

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
