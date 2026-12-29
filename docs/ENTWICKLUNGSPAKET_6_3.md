# EP6.3 · Beameransicht für Einzelturniere und Veranstaltungen

29.12.2026 · OnlineTournament 0.2.11 · [Build 1172](https://github.com/hmiku9457-pixel/OnlineTournament/actions/runs/52585060419) · [Release 40b9daa6](https://github.com/hmiku9457-pixel/OnlineTournament/commit/40b9daa6e6dea1cbef83357a3bd5fbe070432eca)

## Nachbesserung · Scrollende bei langen Ranglisten

OnlineTournament 0.2.12 · [Build 1173](https://github.com/hmiku9457-pixel/OnlineTournament/actions/runs/52632043290) · [Release 2d8a2011](https://github.com/hmiku9457-pixel/OnlineTournament/commit/2d8a2011cf56a9f5f787a3911eb9430103be5443)

Die vertikale Rangliste stoppt, sobald der letzte Teilnehmer vollständig am unteren Tabellenrand sichtbar ist. Die letzte Bewegung verkürzt sich bei Bedarf. Bei 20 sichtbaren Zeilen gelten damit folgende Lesehalte.

| Teilnehmer | Sichtbare Plätze |
|---|---|
| 20 | 1–20 |
| 21 | 1–20 → 2–21 |
| 40 | 1–20 → 21–40 |
| 41 | 1–20 → 21–40 → 22–41 |
| 48 | 1–20 → 21–40 → 29–48 |

Die horizontale Rangliste und die Bewegung des K.-o.-Baums bleiben unverändert. Der Browsertest in `scripts/ep63-browser.mjs` prüft die sichtbaren Bereiche und misst den Abstand der letzten Zeile zum unteren Tabellenrand. Der Fehler ließ sich vor der Korrektur reproduzieren. Danach bestanden die Browserprüfung, alle 802 lokalen Tests und die vollständige Release-CI einschließlich der Live-Prüfung. ESLint meldete weiterhin 32 Warnungen und keine Fehler. Die folgenden Prüfergebnisse zu Build 1172 dokumentieren den ursprünglichen Stand.

## Einsatz

[OnlineTournament öffnen](https://hmiku9457-pixel.github.io/OnlineTournament/), unten an der Versionsanzeige den Build prüfen und im Einzelturnier oder in der Veranstaltung die **Zuschaueransicht** aufrufen. Das Fenster im selben Browserprofil auf den Beamer verschieben. Für **Vollbild** die Maus bewegen oder mit Tab zur Schaltfläche springen. Nach dem Ausblenden der Bedienleiste läuft die Anzeige selbstständig. Die eigenständige Siegerehrung und die Detailansicht bleiben erreichbar.

## Abgleich mit dem freigegebenen Entwurf V13

| Bereich | Verhalten |
|---|---|
| A, B, H, I · Aufbau und Bedienung | Die Projektion übernimmt Tischpositionen, freie Zellen und den Standort der Turnierleitung aus dem Hallenplan. Sie wählt die Aufteilung und das Kartenformat anhand von Hallengeometrie und Fenstergröße. Der bisherige manuelle Formatwähler entfällt. Der Kopf zeigt den Namen und die Uhrzeit. |
| C · Tische | Einheitliche Kartengrößen und ausgeschriebener Status. Ein Plus verbindet nebeneinander angeordnete Doppelpartner, „VS“ trennt Spielseiten. Vornamen werden bei Platzmangel nur dann abgekürzt, wenn die Kurzform eindeutig bleibt. Wettbewerbsfarben verbinden Tisch, Rangliste oder Baum, Vorschau und Fußzeile. |
| D · Gruppen | Bis zu vier Gruppen eines Wettbewerbs bilden einen Block. Bei seitlicher Halle belegt eine Gruppe mit mehr als acht Spielern eine volle Spalte. Die übrigen Gruppen teilen sich den verfügbaren Platz, sofern die Namen und Wertungen lesbar bleiben. |
| D · Schweizer System | Lange Tabellen haben volle Höhe. Bei seitlicher Halle sind bei ausreichender Fläche 20 Plätze pro Abschnitt sichtbar. Oben angeordnete Hallen erlauben bis zu drei Spalten mit je zehn Plätzen und horizontalen Versatz um eine Spalte. Bei Platzmangel verkleinert sich der Abschnitt. Die Platznummern stammen aus der sportlichen Wertung, auch bei Gleichstand. Die Bereichsangabe zählt sichtbare Zeilen. |
| D · Rotation | Die Fußzeile nennt die Wettbewerbe und markiert die aktuelle Auswahl. Statische Seiten mit weiteren Inhalten wechseln nach 30 Sekunden. Scrollende Inhalte erhalten Lesehalte von 15 Sekunden und Zeit für den gesamten Durchlauf. Eine einzelne statische Seite bleibt stehen. |
| E · K.-o. | Bei seitlicher Halle zeigt die Projektion den verbundenen Baum, bei oben liegender Halle eine Rundenübersicht. Ganze Blöcke wechseln gemeinsam. Abgeschlossene Runden vor dem Achtelfinale entfallen. Unbesetzte Finalpartien können bei Platzmangel entfallen. Freilose, bestätigte Ergebnisse, Sieger und gegebenenfalls das Spiel um Platz drei beim Finale sind gekennzeichnet. |
| F, G · Weitere Informationen | Der Zeitplan bleibt in der Turnierleitung. Pause, fehlende Daten, Endplatzierungen und aktive Stichentscheide nutzen die normale Anzeigefläche. Bei unterbrochener Verbindung erscheint ein Hinweis mit Uhrzeit. Lokal gespeicherte Änderungen bleiben im selben Profil verfügbar. |
| J · Nächste Spiele | Links unter dem Hallenplan erscheinen je nach Breite ein oder zwei Begegnungen. Bei oberem Hallenplan stehen rechts so viele Karten untereinander, wie die Höhe zulässt. Vollständige Blöcke wechseln unabhängig vom Turnierfortschritt alle fünf Sekunden. Ein einzelner Block bleibt stehen. |

Die Vorschau übernimmt ausschließlich aktuell zuweisbare, noch wartende Begegnungen aus den vorhandenen Regeln der Turnierleitung. Sind alle zulässigen Tische belegt, kann daher „Keine nächsten Spiele“ erscheinen, obwohl noch Partien ausstehen. Eine Vorschau löst keinen Aufruf aus. Orange kennzeichnet den tatsächlichen Status `READY`. Geht eine Zuweisung sofort in `LIVE` über, steht direkt „Läuft“ am Tisch. Die Projektion erzeugt keinen zusätzlichen Spielzustand.

## Technische Umsetzung und Prüfungen

- `src/pages/SpectatorPage.tsx` und `src/pages/EventSpectatorPage.tsx` liefern die lokalen Turnier- bzw. Veranstaltungsdaten. `src/services/projectionData.ts` liest die sportlichen Wertungen, bestätigten Ergebnisse und Zuweisungskriterien. Die Reihenfolge für die zentrale Vorschau und die Turnierleitung wird gemeinsam bestimmt.
- `src/components/Projection.tsx` verwaltet Vollbild, Verbindung und die vorhandenen Zusatzansichten. `src/components/beamer/` enthält die gekapselte Bildschirmdarstellung, Flächenmessung und die unabhängigen Zeitgeber. Keine Datenbankmigration und keine Änderung der sportlichen Regeln, Spielnummern oder Papierabläufe.
- Lokal mit Node 22.24.0 und npm 10.9.4 bestanden der Infrastrukturtest, die Typprüfung, 802 von 802 Tests in 130 Dateien und der Produktionsbuild. ESLint meldete 32 Warnungen und keine Fehler. Vite wies auf das große JavaScript-Bündel hin. Die lokale Node-Umgebung meldete den experimentellen Proxy-Agenten.
- Chromium mit synthetischen Turnieren zeigte in Build 1172 bei 1920×1080 die Lesehalte 1–20, 21–40 und 41–48 sowie horizontal 1–30, 11–40 und 21–48. Der automatische Test variiert während der Rotation die Anzeigedaten. Die vier Hauptfälle wurden auch im lokal gebauten Paket mit Vollbildwechsel geprüft. Weitere Stichproben umfassten 1280×720, 1366×768 und 1024×768, Gruppen mit 9/8/8 Spielern sowie K.-o.-Doppel mit 16 und 19 Teams.
- Der vollständige GitHub-Lauf bestand einschließlich PostgreSQL 17, isoliertem Supabase-Test, Browserregressionen, Offline-Neustart und Produktionsaudit. Der Deploy-Job bestätigte den Stand von main und das Schema vor der Auslieferung. Danach prüfte er live den Commit, das HTML, den Service-Worker-Digest und die Erreichbarkeit aller Dateien im Release-Manifest. Die Produktivdatenbank wurde nur auf Erreichbarkeit und Schema geprüft.

### Beobachtungen aus lokalen Browserläufen

Der kombinierte lokale Browserlauf scheiterte beim Schließen des Dialogs „Spielerzugänge“ und während der Doppelbildung. Der Online-Test und der Browserlauf für Spielbetrieb und Projektion bestanden jeweils separat. Die lokale Offline-Neustartprüfung benötigt eine wegwerfbare PostgreSQL-Instanz und lief im GitHub-Workflow. Die vollständige Erstellungssuite bestand dort ebenfalls.

Der unveränderte Test für Doppelmeldungen bestand lokal fünfmal einzeln. Zwei weitere Beobachtungen mit Neuladen bestätigten einen kurzen Zwischenzustand in der Teilnehmerverwaltung. Während der Speicherung sind vorübergehend zwei deaktivierte Entfernen-Schaltflächen für dieselbe Person vorhanden. Nach der Speicherbestätigung und nach dem Neuladen ist genau eine Meldung vorhanden. Es wurde keine dauerhafte Dublette festgestellt. Für die Generalprobe diesen Übergang bei langsamer Speicherung mitbeobachten. Die Teilnehmerverwaltung und ihre Tests blieben in EP6.3 unverändert.

## Praktische Abnahme für EP7

1. **Sicht aus der Halle prüfen.** Bei voller Beleuchtung aus der letzten Zuschauerreihe Namen, „VS“, Wettbewerb, Satz- und Ballwerte und die Uhr ablesen. Auch ein Doppel mit langen Nachnamen sowie einen gesperrten Tisch einbeziehen.
2. **Beide Hallenlagen prüfen.** Eine Testveranstaltung mit dem vorgesehenen Hallenplan und eine zweite mit breiterem Raster öffnen. Auf die tatsächlichen Laufwege, die Lage der Turnierleitung und eindeutige Tischnummern achten.
3. **Vorschau während des Betriebs beobachten.** Mindestens drei Blöcke von „Nächste Spiele“ verfolgen. Ein Spiel zuweisen und ein anderes abschließen. Zugewiesene Partien verschwinden aus der Vorschau. Die Tabellenrotation läuft weiter. Bei vollständig belegter Halle und bei Pausen auf gesperrte Begegnungen achten.
4. **Ranglisten bis zum Ende verfolgen.** Vier Achtergruppen, ein 20er- und ein 48er-Schweizer-Feld ausprobieren. Prüfen, ob der letzte Teilnehmer lange genug sichtbar bleibt und die Fußzeile den nächsten Wettbewerb ankündigt. Bei einem geteilten Rang die Turnierwertung vergleichen.
5. **K.-o. und Speicherung abgleichen.** Ein Freilos, einen noch offenen Sieger, ein vorläufiges und ein bestätigtes Ergebnis sowie das Spiel um Platz drei ansehen. Prüfen, dass ein vorläufiges Ergebnis keinen Sieger markiert.
6. **Unterbrechung und Abschluss durchspielen.** In einer Testveranstaltung die Verbindung trennen, lokal erfassen und wieder verbinden. Anzeige mit dem bestätigten Stand vergleichen, anschließend Turnierabschluss und gesonderte Siegerehrung prüfen.

Die tatsächliche Lesbarkeit bei Hallenlicht, die Projektorauflösung und die Wartezeit zwischen Wettbewerben sind vor Ort zu beurteilen. Sehr große Raster und lange Doppelnamen verkleinern die Schrift oder reduzieren die gleichzeitig sichtbaren Zeilen.
