# EP2.5 · Testinfrastruktur und Entwicklungseffizienz

27.12.2026 · Zusatzpaket nach der erfolgreichen manuellen Abnahme von EP2. Der bestehende Entwicklungsplan ab EP3 und die Generalprobe bleiben unverändert.

## Ausgangslage und Entscheidung

Nach EP2 (Version 0.2.4, Build 1163) umfasste Vitest 740 erfolgreiche Tests in 127 Dateien. Dateifilter, Testnamenfilter, Watch-Modus und der Workspace-Testbefehl standen bereits zur Verfügung. Lint, Typprüfung, Build, Dependency-Audit und ein gemeinsamer Release-Workflow für Branch und main waren etabliert. PostgreSQL-Tests setzten eine wegwerfbare lokale Datenbank voraus. Die eigene Supabase-Instanz sowie Browser mit kontrollierter HTTP-Schnittstelle und echter SQL-Anbindung prüften mehrere Integrationsgrenzen.

Die strukturelle Analyse verwendete die vollständige Dateiliste des vorherigen CI-Laufs, Konfigurationen, Skripte und gezielte Codeabschnitte. Sie umfasste auch die seit EP2 hinzugekommenen Szenarien und Hallenprüfungen. Kein vollständiges Einlesen aller Einzeltests.

| Verbesserungspotenzial | Entscheidung |
|---|---|
| Ausführliche Ausgabe bei Erfolg | Einen Vitest-Lauf mit normaler Ausgabe im Log und zusätzlich JSON-Reporter verwenden, kompakte Zusammenfassung ausgeben |
| Zielgerichtete Auswahl | Überlappende Dateifilter für acht Bereiche ergänzen, keine Testdateien verschieben |
| Lange Browserabläufe | Vier bestehende Suiten einzeln ausführbar machen, Szenarien kennzeichnen, Fehlerkontext vor Browserende sichern |
| Wiederholungen in DB-Testskript | 19 Tests erzeugen historische RPC-/Last-Fixtures, 25 Tests das V2-Journal. Beide Läufe sind fachlich notwendig und bleiben erhalten |
| Pflichtprüfung auf Branch und main | Unverändert beibehalten, einschließlich Release-Verifikation |
| Teststrategie | Kompakte AGENTS.md und vierstufigen Testablauf in DEVELOPMENT.md aufnehmen |

## Umsetzung

- `npm test` erzeugt einen kompakten Bericht mit Exit-Code, Sekunden, Dateizahl, ausgeführten, bestandenen, fehlgeschlagenen und übersprungenen Tests. Der vollständige Log und JSON-Bericht bleiben lokal erhalten. Bei Fehlern folgen Testname, Fehlerdetails und begrenzte Log-Auszüge. Fehlender Bericht oder leerer Lauf gilt als Fehler.
- `npm run test:areas` ermittelt die Auswahl. Alle 127 bisherigen Dateien sind mindestens einem Bereich zugeordnet. Die volle Regression bleibt unabhängig von der Einteilung. Neue unklassifizierte Dateien werden angezeigt und automatisch von Vitest erfasst.
- Datenbank- und Browser-Läufe behalten detaillierte Logs. Die Browser-Skripte erhalten eine Szenariokennung vor größeren Sequenzen, ohne bestehende Assertions zu ändern. Beim Fehler geben Creation- und Online-Browser zusätzlich begrenzten Kontext der offenen Testseiten aus. Unabhängige Suiten starten nur ihre benötigten Server. Der parallele Creation-Lauf wird weiterhin geprüft, auch wenn eine andere Suite fehlschlägt.
- Das CI-Artefakt `test-diagnostics` enthält die vollständigen Berichte für sieben Tage. Ein Infrastruktur-Selbsttest prüft die Auswahl, die Zähler, Fehlerweitergabe, Warnungen und die Behandlung eines fehlenden JSON-Berichts. Native Vitest-Ausgabe bleibt als eigener Befehl verfügbar.
- Keine fachliche Produktivlogik, keine Änderung der Produktivdatenbank, der Testframeworks, des Lockfiles oder der bestehenden fachlichen Testdateien. Keine fachlichen Assertions entfernt oder abgeschwächt.

### Kurzreferenz

| Befehl | Zweck |
|---|---|
| `npm test -- tests/eventControl.test.ts -t "Testname"` | Stufe 1, gezielte Prüfung |
| `npm run test:areas -- events` | Dateien eines Bereichs ermitteln |
| `npm test -- --area=events,storage` | Stufe 2, Vereinigung der Bereiche |
| `npm test` | Stufe 3, vollständige Tests |
| `npm run test:raw -- tests/eventControl.test.ts` | Native Diagnose |
| `npm run test:browser -- ep17` | Hallen-, Beamer- und Ergebnis-Browserprüfung |
| `npm run test:browser -- offline` | Build mit SQL und EP2, benötigt vorherigen Build und vorbereitete Test-DB |
| `npm run test:db` | Vollständige isolierte Datenbankintegration |
| `npm run test:all` | Vollständige lokale technische Prüfung |

Siehe [Entwicklungsanweisungen](../AGENTS.md) und [Entwicklungsdokumentation](DEVELOPMENT.md) für Voraussetzungen und alle Befehle. Die vollständige CI enthält weiterhin alle Suiten.

## Messung und Abnahme

| Kennzahl | EP2 – Build 1163 | EP2.5 – CI 1724 |
|---|---:|---:|
| Fachliche Vitest-Testdateien | 127 | 127 |
| Tests bestanden | 740/740 | 740/740 |
| Erneute Fixture-Tests | 19 + 25 | 19 + 25 |
| Lint | 0 Fehler, 27 Warnungen | 0 Fehler, 27 Warnungen |
| Ausgabe Vitest-CI-Schritt (UTF-8-Bytes) | 8.618 | 388 |
| Ausgabe Vitest-CI-Schritt (Zeilen) | 165 | 13 |
| CI-Dauer des Unit-Schritts | ca. 17,2 s | ca. 11,4 s |

Messmethode: Vergleich der Job-Protokolle der vollständigen Validierung, beim Textvergleich ohne Zeitstempel und ANSI-Farbcodes; jeweils der Abschnitt von `Run npm test` bis zum nächsten DB-Schritt. Damit sinkt die sichtbare Ausgabe des vollständigen erfolgreichen Vitest-Schritts im Branch-Lauf um rund 95,5 %. Der vollständige rohe Vitest-Log ist weiterhin als Datei vorhanden. Der Unit-Lauf war auf diesem Runner schneller; SQL dauerte dagegen länger und Browser kürzer. Daraus lässt sich keine verlässliche Beschleunigung der Gesamtlaufzeit ableiten.

Der Tokenverbrauch selbst wurde nicht gemessen. 95,5 % weniger Ausgabe bedeutet keine 95,5 % weniger Gesamt-Tokenverbrauch. Die erwartete Einsparung entsteht durch kleinere Toolausgaben, weniger vollständige Quellcodelektüre und gezielte Wiederholung betroffener Tests. Die vollständigen Release-Tests werden weiterhin durchlaufen.

- [CI 1724](https://github.com/hmiku9457-pixel/OnlineTournament/actions/runs/52123513352) am [geprüften Commit](https://github.com/hmiku9457-pixel/OnlineTournament/commit/b9034a001eff7bf3cbfe6ad434a53408117f9870) vollständig erfolgreich. PostgreSQL, 132 Replays aus acht Turnieren, V2-Journal, lokale Supabase-Instanz, Browser einschließlich EP2 und Artifacts bestanden. Advisory-Audit meldete keine bekannten Schwachstellen.
- [Build 1164](https://github.com/hmiku9457-pixel/OnlineTournament/actions/runs/52124220844) auf main vollständig geprüft und veröffentlicht. Erneut 740/740 Tests in 127 Dateien, 19 + 25 Fixture-Tests, sämtliche Pflichtprüfungen und 0 Lint-Fehler bei 27 unveränderten Warnungen. Unit-Schritt wiederum 388 Bytes (13 Zeilen). Das [Diagnoseartefakt](https://github.com/hmiku9457-pixel/OnlineTournament/actions/runs/52124220844/artifacts/17981399303) wurde erfolgreich erstellt. Commit, HTML, Service Worker und Release-Dateien sind vom Veröffentlichungsworkflow überprüft. Es wurden keine Änderungen an der produktiven Datenbank vorgenommen.
- Die Auswahl wurde mit künstlicher Dateistruktur, der echten CI-Datei-Inventur und gezielten Vitest-Dateiaufrufen für beide Fixture-Läufe geprüft. Die vier Browser-Gruppen liefen gemeinsam über denselben Runner. Ein gesonderter zusätzlicher Browserlauf pro Auswahl wäre dafür redundant.

## Grenzen und Fortsetzung

Die großen sequenziellen Browser-Skripte können weiterhin nicht beliebig mitten in einer Suite neu gestartet werden. Ein solcher Umbau erfordert unabhängige Startzustände und sollte erst nach dem Ortsturnier erfolgen. Ebenfalls zurückgestellt bleiben eine tiefere fachliche Testkonsolidierung, umfangreiche Fixture-Refactorings sowie eine umfassende Laufzeitoptimierung. Die heutigen Filter sind ein wartbarer Einstieg über Namen und keine formale Abhängigkeitsanalyse. Neue Anforderungen und relevante Abhängigkeiten weiterhin fachlich zuordnen.

EP2.5 ist technisch abgeschlossen. EP3 kann mit der in AGENTS.md dokumentierten Arbeitsweise beginnen. Das geplante sportliche Regelwerk, die Systemprüfung und die reale Generalprobe sind dadurch unverändert.
