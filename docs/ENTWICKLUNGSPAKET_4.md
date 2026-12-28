# EP4 · Spielnummern und operativer Spielzettelbetrieb

28.12.2026 · OnlineTournament 0.2.7 · [Release ffc78455](https://github.com/hmiku9457-pixel/OnlineTournament/commit/ffc78455165a3bc38210a85ff7e7ee4218a636d3) · [Vergleich mit EP3.1](https://github.com/hmiku9457-pixel/OnlineTournament/compare/cc9b148ecae45d824ad4d4ae18b6bf39befc0ed5...ffc78455165a3bc38210a85ff7e7ee4218a636d3)

**Veröffentlicht und technisch geprüft. Die manuelle Abnahme steht aus.** Die [Live-Seite](https://hmiku9457-pixel.github.io/OnlineTournament/) zeigte im Browser `v0.2.7 · Build 1167 · ffc78455`. Die Prüfung der Startseite erfolgte ohne Änderungen an Turnierdaten.

## Ablauf am Turniertag

1. **Spielzettel drucken** in der Turnierleitung öffnen. Die Voreinstellung liefert vier gedrehte BO5-Zettel mit Schnittlinien. Die Anzahl der Exemplare im Browser einstellen. Bei der Generalprobe gilt weiter BO3.
2. Nummer, physischen Tisch und Spieler A/B auf dem Blankozettel eintragen. Das Spiel über das Mikrofon aufrufen.
3. Bei Rückgabe im Hallenplan auf die laufende Partie klicken. Für den direkten Zugriff in der Veranstaltung oder im Einzelturnier alternativ die Spielnummer eingeben. Zum Beispiel führen `42`, `00042` und `#42` zum selben Registereintrag.
4. Namen, Reihenfolge, Wettbewerb und Runde prüfen. Die Sätze einzeln oder in einer Zeile eintragen. Bei BO3 ergibt `7 -8 10` aus Sicht von A die Sätze 11:7, 8:11 und 12:10. Die Vorschau vor der Bestätigung mit dem Zettel vergleichen.
5. Die Tischfreigabe abwarten. Die Serverbestätigung kann später eintreffen. Bei einem vorübergehenden Übertragungsfehler die Speicherung erneut versuchen oder bewusst offline weiterarbeiten. Bei lokaler Schreibstörung den Tisch belegt lassen, den Zettel aufbewahren und die gespeicherte Fassung prüfen. Die [Notfallanleitung](DISASTER_RECOVERY.md#spielzettel-und-ergebnisrücklauf-ep4) beschreibt den Gerätewechsel und das Nachtragen fehlender Ergebnisse.

## Implementierung

| Paket | Ergebnis | Zentrale Dateien |
|---|---|---|
| EP4.1 | Exakter Zugriff über das vorhandene Nummernregister. Die Suche prüft Wettbewerb, Nummer, Spiel und stabile Teilnehmer-IDs. Historie, Storno und der Sonderfall 00000 bleiben erhalten. | [paperResult.ts](../src/services/paperResult.ts), [PaperAccess.tsx](../src/components/PaperAccess.tsx) |
| EP4.2 | Ergebnis, Audit und gegebenenfalls Journal laufen im gemeinsamen Schreibvorgang. Bis zum Abschluss der IndexedDB-Transaktion bleibt der bisherige lokale Stand sichtbar. Währenddessen sind Folgeaktionen gesperrt. Doppelte Bestätigung, veraltete Eingaben und identische Korrekturen werden abgefangen. | [localTournamentStorage.ts](../src/services/localTournamentStorage.ts), [WorkspaceStatus.tsx](../src/components/WorkspaceStatus.tsx), [shortSetNotation.ts](../src/domain/shortSetNotation.ts) |
| EP4.3 | Hallenplan und Nummernsuche verwenden die bestehende Ergebniseingabe. Die Suche erhält den Fokus zurück. Bereits gespeicherte Ergebnisse öffnen lesend. Nachträge ohne Tisch erfordern eine Bestätigung. | [EventLivePanel.tsx](../src/components/EventLivePanel.tsx), [TournamentControlPage.tsx](../src/pages/TournamentControlPage.tsx), [QuickScore.tsx](../src/components/QuickScore.tsx), [SetBySetEntry.tsx](../src/components/SetBySetEntry.tsx), [ScoreMatchEntry.tsx](../src/components/ScoreMatchEntry.tsx) |
| EP4.4 | Eine Druckvorlage für Vorschau und Druck, 4 oder 8 Blankozettel auf A4, BO3/5/7 und optionale Schnittlinien. Die Anwendung erzeugt eine Seite. | [SlipPrint.tsx](../src/components/SlipPrint.tsx), [SlipPrint.css](../src/components/SlipPrint.css) |
| EP4.5 | Erweiterte Tests mit synthetischen Daten, Notfallablauf und manuelle Abnahmematrix. | [Browsertests](../scripts/ep4-browser.mjs), [Hallenbetrieb](../scripts/ep17-browser.mjs), [Online-Ausfall](../scripts/ep2-browser.mjs), [Speichertests](../tests/workspaceTournament.test.ts) |

Die fachlichen Regeln und die Spielnummernvergabe bleiben erhalten. Es waren keine Migrationen oder Änderungen der produktiven Datenbank nötig. Das Projekt verwendet die bisherigen Abhängigkeiten. Der Versionswechsel im Lockfile betrifft die Anwendung. Der Funktionsstand umfasst 26 geänderte Dateien gegenüber cc9b148e, 1.146 hinzugefügte und 84 entfernte Zeilen einschließlich der Tests und der Notfallanleitung.

## Prüfbericht

| Prüfung | Ergebnis |
|---|---|
| Testinfrastruktur | 127 Dateien, acht Bereiche, keine unklassifizierten Tests |
| Gezielte Tests | Vier neue Vitest-Fälle bestanden. Zwischenprüfung der Bereiche Events, Ergebnisse, Speicher und Online mit 479 bestandenen Tests |
| Vollständige lokale Regression | 773 von 773 Tests in 127 Dateien bestanden, keine übersprungen |
| Lokaler Build | Typprüfung und Produktionsbuild bestanden. 27 Lint-Warnungen, keine Lint-Fehler. Vite weist auf die Größe des Hauptbundles hin. |
| Lokale Browserläufe | Turniererstellung, Online-Einzelturnier und Hallenbetrieb bestanden. Die Prüfung umfasst eine verzögerte Transaktion, einen echten IndexedDB-Abbruch im Testbrowser, Rückfokus und korrekte Fortschrittsanzeige nach einem Nachtrag. |
| Druck | Alle sechs Varianten mit und ohne Schnittlinien als einseitige A4-PDFs geprüft. Die sechs Ansichten mit Schnittlinien zusätzlich visuell kontrolliert. |
| Zusätzlicher lokaler Ausfalltest | Bei simulierter Serverantwort 503 und funktionierender Internetverbindung wurden zwei Partien abgeschlossen. Nach Offlinebetrieb, zwei Neuladungen und Abgleich waren beide Ergebnisse sowie vier weitere belegte Tische vorhanden. |
| [Entwicklungszweig, Lauf 1733](https://github.com/hmiku9457-pixel/OnlineTournament/actions/runs/52261153784) | Alle Pflichtprüfungen für den Funktionsstand ffc78455 bestanden. |
| [main, Build 1167](https://github.com/hmiku9457-pixel/OnlineTournament/actions/runs/52261984285) | 773 von 773 Tests in 127 Dateien bestanden, keine übersprungen. Typprüfung und Produktionsbuild erfolgreich, dieselben 27 Lint-Warnungen und der Hinweis zur Bundlegröße. Keine gemeldeten Schwachstellen im Audit der Produktionsabhängigkeiten. |
| Integration in GitHub Actions | PostgreSQL 17 und separate Supabase-Instanz mit Auth und PostgREST bestanden. Kontentrennung, wiederholte Übermittlung, atomare Ablehnung und Übergabe der Schreibberechtigung geprüft. |
| Browser in GitHub Actions | Alle vier Testreihen bestanden. Die Offline-Prüfung umfasst den temporären Fehler beim Speichern einer einzelnen Partie, die Wiederaufnahme mit sechs Wettbewerben, zwei Browserprofilen und den Abgleich mit PostgreSQL. |
| [Veröffentlichung](https://github.com/hmiku9457-pixel/OnlineTournament/actions/runs/52261984285/job/161621541480) | Erreichbarkeit und Schema 2 der produktiven Datenbank lesend bestätigt. GitHub Pages hat das geprüfte Artefakt ausgeliefert. Commit im Manifest und HTML, Service-Worker-Digest und Erreichbarkeit aller aufgeführten Dateien erfolgreich geprüft. |

Lokale Umgebung mit Node 24.24.0, npm 11.21.3 und verfügbarem Chromium. Die lokale Umgebung stellte keine PostgreSQL-Instanz bereit. GitHub Actions hat den vollständigen Pflichtlauf mit Node 22.24.0, npm 10.9.4 und isolierten Datenbankdiensten ausgeführt. Die fachlichen Vorgaben blieben unverändert.

### Befunde und Korrekturen

- Im ersten Drucklauf führte die globale Tabellenbreite zusammen mit dem gedrehten Layout zu Überschneidungen und einer Folgeseite. Die Vorlage hat jetzt eigene Tabellenmaße und feste Druckgrenzen.
- Beim Nachtragen konnte die Einzelübersicht den alten Fortschritt zeigen und der Fokus zu früh wechseln. Der Abschluss aktualisiert jetzt die Übersicht und setzt den Fokus nach dem Schließen des Dialogs. Ereignisse für Protokoll und Spielstand werden erst nach erfolgreicher Speicherung weitergegeben.
- Der Test für einen einzelnen abgelehnten Übertragungsversuch lädt die direkt im Test vorbereitete Halle vor der Eingabe neu. Dadurch greift er auf den aktuellen Veranstaltungsstand zu.

## Manuelle Abnahme durch die Turnierleitung

Alle folgenden Fälle bleiben bis zur manuellen Rückmeldung offen. Für Ausfälle und Gerätewechsel eine eigene Testveranstaltung verwenden. Fehler bei der lokalen Transaktion wurden im automatisierten Test absichtlich ausgelöst.

| ID | Test | Erwartung |
|---|---|---|
| M01 | Blankodruck vor Turnierstart, Standard 4×BO5 | A4 hoch, 4 gedrehte Querzettel, freigegebene Felder, handschriftlich prüfen |
| M02 | Alle anderen 4/8×BO3/5/7-Varianten, Schnittlinien an/aus | Richtige Satzspalten, vollständige Zettel, 8×BO7 praktisch nutzbar oder konkreten Befund melden |
| M03 | Vorschau/als PDF drucken, mehrere Exemplare im Browser/System wählen | Einseitige A4-Vorlage, keine anwendungseigene Seitenmenge, keine Leerseite oder UI-Elemente |
| M04 | Zwei Wettbewerbe, gleiche Namen, Tischzuweisung und Verlegung | Nummer/Tisch/A/B eindeutig, Verlegung erhält Nummer |
| M05 | Ergebnis über Klick im Hallenplan, satzweise und zeilenweise | Bestehender Dialog direkt erreichbar, Vorschau/Bestätigung wie bisher, sauberer Rücksprung zum Hallenplan |
| M06 | Dieselbe Art Ergebnis im ergänzenden Nummernsuchweg | Exakter Treffer, korrekter Fokus, gleicher Ergebnisprozess, nach Erfolg Suchfeld fokussiert |
| M07 | Ungültige Syntax, -0, BO1 und bestehende Bestätigungen | Kein Umdeuten oder vorzeitiges Beenden, gültige Eingaben bleiben möglich |
| M08 | Fertigen Zettel erneut vorlegen, danach ausdrücklich korrigieren, Storno/unbekannte Nummer/historische Partie | Keine Doppelbuchung, Korrektur nur zulässig und auditiert, Storno/unbekannt nicht editierbar |
| M09 | Einzelner temporärer Online-Speicherfehler bei lokal speicherbarem Ergebnis | Wiederholen oder Offlinewechsel verfügbar, Eingabe bleibt, Tisch nach lokaler Bestätigung nutzbar, weitere Spiele möglich |
| M10 | Offline weitere Spiele erfassen, neu laden und wieder verbinden | Resultate/Nummern/Journal erhalten, Sync ohne Doppelbuchung |
| M11 | Lokalen Commit in Testumgebung verzögern bzw. scheitern lassen, Konflikt/Lease/ungültige Daten | Keine verfrühte Freigabe, kein falscher Erfolg, Eingabe erhalten, kein unzulässiger Offline-Bypass |
| M12 | Gerätewechsel mit aktuellem Backup und Papierzettel ohne Tisch | Nur belegbare zulässige Rekonstruktion mit Bestätigung, keine künstliche Zuweisung oder Duplikate |
| M13 | Zu alter Backupstand, spätere Nummern/Entscheidungsspiele und mehrdeutige Paarung | Konflikt erkennen, neuere Quelle suchen bzw. belegbar chronologisch rekonstruieren, bei Unsicherheit Halt |
| M14 | Gruppen-, Schweizer- und KO-Ablauf inkl. EP3.1-Entscheidungssatz/-spiel/-runde | Nummern, sportliche Abhängigkeiten, Ergebnis- und Abschlusskontrolle bleiben konsistent |

**Grenzen.** Das Schreiben auf echten Zetteln muss am verwendeten Drucker beurteilt werden, besonders bei acht BO7-Zetteln. Bei Verlust eines neueren Nummernregisters kann eine ältere Sicherung die ursprüngliche Bindung späterer Partien nicht garantieren. Mehrdeutige Zettel zurückstellen, bis die Paarung anhand verlässlicher Unterlagen feststeht. Der Offlinebetrieb setzt ein funktionsfähiges lokales Browserprofil und ein einziges schreibendes Leitungsgerät voraus.
