# EP3.1 · Implementierungs- und Abnahmebericht

28.12.2026 · Version **0.2.6** · [Build 1166](https://github.com/hmiku9457-pixel/OnlineTournament/actions/runs/52192996562) · [Release fc20c4c6](https://github.com/hmiku9457-pixel/OnlineTournament/commit/fc20c4c6d8d26f342a3f11d0aca71ae7edb96f6a) · [Vergleich mit EP3](https://github.com/hmiku9457-pixel/OnlineTournament/compare/bc8b4265859f8347675c456d52f89fff5cd9b42f...fc20c4c6d8d26f342a3f11d0aca71ae7edb96f6a)

**Technisch veröffentlicht und live geprüft.** Die Turnierleitung kann bei einem sportlichen Gleichstand direkt eine Partie ansetzen. Beim Doppelrückzug in einem Halbfinale entscheidet das andere Halbfinale über den Turniersieg.

## Fachlicher Umfang

| Bereich | Verhalten |
|---|---|
| Zwei gleichplatzierte Teilnehmer | Die Turnierleitung wählt den voreingestellten Losentscheid, einen Entscheidungssatz oder ein vollständiges Entscheidungsspiel. Der Satz ist nur bei Satzsportarten verfügbar. Für das Spiel lässt sich Best of 1, 3, 5 oder 7 wählen. |
| Mindestens drei Teilnehmer | Neben dem Los steht eine eigene Runde „Jeder gegen jeden“ bereit. Es gibt genau eine Begegnung je Paar. Für einen verbleibenden Gleichstand entscheidet die Turnierleitung erneut. Bereits gesicherte Plätze bleiben bestehen. |
| Auswertung | Die Entscheidung gilt für den Turniersieg oder die Qualifikationsgrenze. Reguläre Gruppen-, Liga- und Schweizer Wertungen bleiben getrennt. Nur eine ausdrücklich gewählte zusätzliche Schweizer Runde zählt für das ganze Feld und das Rundenlimit. |
| Spielbetrieb | Die Spiele erhalten IDs, Spielnummern und Tische. Sie laufen durch Ergebniseingabe, Abschlusskontrolle, Protokoll und Speicherung. Die Turnierleitung kann eine Ansetzung vor dem ersten Spielstart zurücknehmen. Änderungen der Grundlage entwerten abhängige Entscheidungen. Begonnene Folgebegegnungen sperren die entsprechende Korrektur. |
| Doppelrückzug im Halbfinale | Das andere Halbfinale entscheidet Platz 1 und 2 mit seiner ursprünglichen ID und seinem Spielformat. Die Zurückgezogenen teilen Platz 3–4. Finale und Bronzespiel erscheinen als „Entfällt“. Sie belegen keinen Tisch und benötigen keine Ergebniseingabe. |
| Platzierung und Herkunft | Die Teilnehmeransicht verwendet die bestätigten Endplätze. Vorphasenplatz und Herkunft stehen zusammen. Ein leerer Viertelfinalzweig bleibt ein Freilos. Ein zurückgezogenes Finalistenpaar erzeugt keinen erfundenen Sieger. |
| Startkontrolle | Eine unzulässige Folgephase nennt die geplante und die verfügbare Teilnehmerzahl beziehungsweise das zulässige Gruppen- oder Rundenlimit und eine Korrekturmöglichkeit. |

Die Vorgaben für die Generalprobe bleiben BO3, Losentscheid und kein ausgespieltes Bronzespiel.

## Umfang gegenüber EP3

Der Vergleich verwendet den veröffentlichten [Build 1165](https://github.com/hmiku9457-pixel/OnlineTournament/actions/runs/52157202526) mit Version 0.2.5 als Basis. Die Zählung folgt `git diff --numstat`. Der nachgelagerte Dokumentationscommit ist separat.

| Bereich | Dateien | Hinzugefügt | Entfernt |
|---|---:|---:|---:|
| Anwendung und Oberfläche | 14 | 463 | 105 |
| Supabase-Migration | 1 | 369 | 0 |
| Vitest einschließlich der V2-Testdaten | 4 | 307 | 2 |
| SQL-Tests | 1 | 48 | 0 |
| Browser- und Integrationsskripte | 3 | 105 | 10 |
| Version und Lockfile | 2 | 3 | 3 |
| **Gesamt** | **25** | **1.295** | **120** |

Netto kamen 1.175 Zeilen hinzu. 22 Dateien wurden bearbeitet, drei neu angelegt. Die Migration enthält vollständige Ersatzdefinitionen bestehender Funktionen. Die Zeilenzahl umfasst auch diese unveränderten Abschnitte. Die Abhängigkeiten blieben unverändert.

## Prüfbericht nach EP2.5

Vitest stieg von **753 auf 769 Tests** in weiterhin 127 Dateien. Alle 16 neuen Fälle liefen im vollständigen Durchgang. 13 betreffen den Betrieb der Turnierleitung und die Gruppen- und K.-o.-Regeln, drei den Punktesport. Gegenüber den 740 Tests nach EP2.5 beträgt der Zuwachs 29. Die erweiterten Browser-, Datenbank- und Wiederherstellungsszenarien sind in diesem Zuwachs nicht enthalten.

| Prüfung | Umfang und Ergebnis |
|---|---|
| Gezielte Vitest-Läufe | Acht lokale Aufrufe, darunter eine unveränderte Wiederholung nach einem Fehler beim Bearbeiten. Die erweiterten Fälle bestanden zuletzt mit 14/14 und 2/2. |
| Bereichsläufe | Sieben betroffene Bereiche einschließlich Onlinebetrieb und Darstellung. Erst 704/704, dann 712/712 in 120 Dateien. Die beiden abschließenden Gruppenfälle kamen danach hinzu. |
| Lokaler Gesamtlauf | 769/769, keine übersprungenen Tests. Ein vollständiger Lauf in 8,17 Sekunden. Infrastruktur-Selbsttest, Typprüfung und Build bestanden. |
| Datenbank | Zwei vollständige lokale Durchläufe. Je Durchlauf erzeugten 19 und 25 Tests die Testdaten für die Datenbank. Die Wiederholungen zählen nicht als zusätzliche Tests. PostgreSQL 17 prüfte unter anderem 132 Anwendungsstände aus acht synthetischen Turnieren, 18 Wertungs- und neun Entscheidungsfälle sowie die Lesezugriffe unter Last. |
| EP3.1-Datenbankfälle | Der neue SQL-Test prüfte gültiges BO3 und zehn unzulässige Änderungen. Der V2-Test übertrug das IndexedDB-Journal einschließlich BO3, zweistufigem Rückzug, Veranstaltungswechsel und 19 vergebenen Spielnummern. Rückbau der fünf geänderten Funktionen in einer lokalen Transaktion erfolgreich geprüft. |
| Chromium | Fünf gezielte Aufrufe der erweiterten Suite für Turnierleitung und Hallenbetrieb. Danach ein vollständiger Durchlauf aller vier Suiten. Die Details stehen unten. |

Die lokalen Prüfungen verwendeten Node 24.24.0, npm 11.21.3 und ein separat bereitgestelltes Chromium. Der lokale Paketmanager meldete die abweichende Engine und eine Proxy-Konfigurationswarnung. Die GitHub-Prüfungen verwenden die Projektversionen Node 22.24.0 und npm 10.9.4. Lokal meldete ESLint 0 Fehler und 27 Warnungen, vor allem zu React-Hooks und Fast Refresh. Vite wies auf das große JavaScript-Bundle hin. Die Warnungen bleiben offen.

### Browser- und Integrationstests

- **Turniererstellung** mit Entwürfen, Empfehlungen, Zeitplanung, Pausen, Einzel- und Doppelmeldungen, Wiederherstellung und Löschbestätigung.
- **Onlinebetrieb** mit Anmeldung, Veröffentlichung, Ergebnisvorschlägen, zweitem Browser, veralteter Revision, unterbrochener Erstellung und Wiederaufnahme.
- **Einzel- und Veranstaltungsleitung** mit Tischbelegung, Hallenanzeige, Ergebniskorrektur, Einzel- und Sammelfreigabe. Für EP3.1 wurden Los als Vorgabe, Satzansetzung und Rücknahme, BO3 mit Neuladen und Abschluss, eine Dreier-Entscheidungsrunde am Hallentisch und der Doppelrückzug in Turnierleitung und Zuschaueransicht geprüft.
- **Offlinebetrieb** mit zwei Profilen, sechs Wettbewerben, Geräteübergabe, Sicherungsdatei, Neustart, Verbindungsfehlern, verlorener Serverantwort und Konfliktauflösung gegen die isolierte PostgreSQL-Datenbank.

### Korrekturschleifen

1. Ein bisheriger Test erwartete für einen ausgeschiedenen Teilnehmer den vorläufigen Gruppenbereich. Die Prüfung erwartet jetzt den bestätigten Endplatz einschließlich Gruppenherkunft.
2. Nach dem bereits gespielten Parallelhalbfinale vergab der erste Rückzug Bronze vorläufig kampflos und blockierte den zweiten. Die Anwendung und die Datenbank erlauben die Rücknahme dieses ungespielten, ungeprüften Automatismus. Gespielte Folgepartien bleiben geschützt.
3. Der erste neue Browserablauf suchte nach einem Neuladen den Zuweisungsknopf auf der Übersichtsseite. Der Test wechselt jetzt wie im normalen Bedienablauf zur Turnierleitung.
4. Ein kampfloser Bronzegewinn blockierte den Rückzug des zweiten Bronzeteilnehmers. Die Korrektur lässt diese zweite Abmeldung vor der Bestätigung zu und erhält das gespielte Finale.

## Veröffentlichung und Datenbank

Die Migration [20261228000458_ep31_tie_rounds.sql](../supabase/migrations/20261228000458_ep31_tie_rounds.sql) ergänzt zwei private Funktionen und einen Trigger und aktualisiert fünf bestehende Prüfungen. Vorab wurden die Sicherungsstände mit den aktuellen Revisionen verglichen. Die sieben Funktionskörper stimmen nach der Umstellung mit der eingecheckten Migration überein. Der Workspace-Vertrag bleibt auf Version 2. Die Tests verwendeten ausschließlich synthetische Daten in isolierten Umgebungen. Die produktive Migration änderte keine Turnierinhalte.

| Prüfung | Nachweis | Ergebnis |
|---|---|---|
| Entwicklungsbranch | [CI 1730](https://github.com/hmiku9457-pixel/OnlineTournament/actions/runs/52192339959) | Erfolgreich, 303 Sekunden |
| main und Pages | [Build 1166](https://github.com/hmiku9457-pixel/OnlineTournament/actions/runs/52192996562) | Erfolgreich, 324 Sekunden |

Beide GitHub-Läufe prüften denselben Release-Commit mit gesperrten Abhängigkeiten, Gesamttests, PostgreSQL, separater Supabase-Instanz mit Auth und PostgREST, Build und Browsern. Der Pages-Workflow prüfte vor dem Deployment den Stand von main und das produktive Schema. Anschließend bestätigte er die Commit-ID im [Manifest](https://hmiku9457-pixel.github.io/OnlineTournament/release.json) und in der Startseite, den Service-Worker-Digest und die Erreichbarkeit aller Manifestdateien. In Chrome öffnete sich die Live-Startseite mit der sichtbaren Kennung „v0.2.6 · Build 1166 · fc20c4c6“. Ein abschließender Lesezugriff bestätigte den Datenbankzustand und das aktive Prüfverfahren. Der nachgelagerte Dokumentationscommit ändert den ausgelieferten Build nicht.

## Manuelle Abnahme am Einsatzgerät

Die folgenden Schritte sind für eine eigene Abnahme mit Testturnieren gedacht. Die technischen Prüfungen sind davon getrennt.

| Fall | Durchführung | Erwartung |
|---|---|---|
| M01 | Sechs Teilnehmer, zuerst Jeder gegen jeden, danach Vierer-K.-o. Vor dem Start drei zurückziehen, anschließend einen wieder aufnehmen. | Die Startkontrolle nennt Phase 2, vier benötigte und drei verfügbare Teilnehmer. Nach der Wiederaufnahme ist der Start möglich. |
| M02 | Vier Teilnehmer in zwei Gruppen, ohne Folgephase. Beide Gruppenspiele abschließen. | „Entscheidungsverfahren wählen“ öffnet den Dialog mit Los als Vorgabe. Ein Gewinner und die Dokumentation der Ziehung sind erforderlich. |
| M03 | Dieselbe Konstellation neu anlegen, Entscheidungssatz wählen und einem Tisch zuweisen. | Ein gewonnener Satz reicht. Erst die Abschlusskontrolle beendet das Turnier. |
| M04 | Entscheidungsspiel wählen, BO3 einstellen und 11:7, 5:11, 11:9 erfassen. | Bei 1:1 bleibt das Spiel offen. Der Gewinner des dritten Satzes steht nach Freigabe auf Platz 1. |
| M05 | Sechs Teilnehmer auf drei Gruppen verteilen. Alle Gruppenspiele abschließen und Entscheidungsrunde wählen. | Drei Spiele und eine getrennte Tabelle. Bei drei gleich hohen Siegen im Kreis ist erneut eine bewusste Auswahl erforderlich. |
| M06 | Vierer-K.-o. starten. Beide Teilnehmer desselben Halbfinals zurückziehen. Das andere Halbfinale einmal vorher, in einem zweiten Turnier danach spielen. | In beiden Ansichten entfallen Finale und Platz 3. Die Plätze lauten 1, 2, 3–4, 3–4. |
| M07 | Vor der Freigabe das Ergebnis des entscheidenden Spiels korrigieren. | Sieger und Verlierer wechseln die Plätze. Die Korrektur erscheint im Protokoll und muss geprüft werden. |
| M08 | Während eines zugewiesenen Entscheidungsspiels die Speicherung abwarten und neu laden. | Spielnummer, Tisch, Teilnehmer und Format bleiben erhalten. Es gibt keine zweite Ansetzung. |

Die manuelle Abnahme von EP3.1 und die Generalprobe vor Ort bleiben offen.
