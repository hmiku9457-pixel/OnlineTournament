# EP6.1 · Nachbesserungen nach der manuellen Abnahme

29.12.2026 · OnlineTournament 0.2.9 · Build 1169 · [Release 958a7d23](https://github.com/hmiku9457-pixel/OnlineTournament/commit/958a7d234b371c50cf9d517ce0e84acdfb92021b) · Basis [EP6, 28436eb4](https://github.com/hmiku9457-pixel/OnlineTournament/commit/28436eb4228c88db15ebf25c1dccf5bc0520147f) · [Prüfläufe des Entwicklungsbranches](https://github.com/hmiku9457-pixel/OnlineTournament/actions?query=branch%3Aep6.1)

**Veröffentlicht und technisch geprüft.** Die [Live-Seite](https://hmiku9457-pixel.github.io/OnlineTournament/) enthält alle 27 Änderungen. Die Freigabe für 026 umfasst einen benannten Entwurf und einen manuell bestätigten Wechsel. Die praktische Abnahme von EP6.1 steht aus. EP7 bleibt die Generalprobe für den 16. Januar 2027.

## Änderungen je Finding

Die Nummern beziehen sich auf die finale Konsolidierung EP6.1. Die gemeinsame Gestaltung steht in `src/refinements.css`.

| ID | Ort im Code | Umgesetzte Änderung |
|---|---|---|
| 001 | CreateTournamentPage | „Individuelle Planung“ steht bei geänderter Empfehlung am Kartenkopf. |
| 002 | CreateTournamentPage | Die aufklappbare Hilfe heißt „Turniersysteme erklärt“. |
| 003 | CreateTournamentPage | Lokale Namenskonflikte stehen beim Eingabefeld. Die letzte Prüfung führt bei einer inzwischen entstandenen Sperre zu Schritt 1 zurück. |
| 004 | Zusammenfassung | Beginn und Ende mit Innenabstand, Dauer in der Mitte. |
| 005 | TournamentControlPage | Feste Teilnehmerspalten, gleich breite Aktionen und kurzer Rückzugsstatus mit Details. |
| 006 | CreateTournamentPage | Abbrechen und Prüfen/Speichern oben und unten verwenden dieselben Abläufe. |
| 007 | TournamentControlPage | Zweizeiliger Kopf mit Zusatzdaten oben, Zuschauerzugang und Menü hinter der Primäraktion in der Aktionsreihe. |
| 008 | TournamentControlPage, Operations | Kompaktere Karte mit Zuweisungsdauer, Spielkennung, Ergebnisperspektive und Satzeingabe. |
| 009 | Operations, TournamentControlPage | Warteliste mit Spaltenkopf, Filtern und Tags für Tisch, Pause und Zuweisbarkeit. |
| 010 | Übersichtsraster | Freie, gesperrte und belegte Tischkarten nutzen die gleiche Rasterhöhe. |
| 011 | Projection | Bis zu zwei Tabellen mit sportabhängigen Spalten. Die Namen einer Begegnung stehen untereinander. |
| 012 | ProjectionPreference, projectionLayout | Quadratisch, horizontal oder vertikal auf einem Querformatbildschirm. Die räumliche Tischfolge bleibt erhalten. |
| 013 | DashboardPage | Aktionen der Veranstaltungskarten sind gleich hoch. Öffnen bleibt unten rechts. |
| 014 | DashboardPage | Kompakterer Kopf und farbige Kennzahlen. |
| 015 | WorkspaceStatus, AppShell, vite.config.ts | Synchronisierung und Kontostatus überarbeitet. Versionsnummer mit abrufbaren Build- und Commitdetails. |
| 016 | podium, FinalStandingsList, Projection | Geteilte dritte Plätze erscheinen gemeinsam im Podest und entfallen in der Restliste. Die Wertung bleibt unverändert. |
| 017 | Turnierverlauf | Auswahlrahmen und fachliche Statusfarbe werden getrennt dargestellt. |
| 018 | ProjectionTree, projectionLayout, eventDisplay | Bis zu drei Runden ab der ersten offenen Runde, höchstens vier Ausgangsspiele und ihre Nachfolger. Das Spiel um Platz drei steht separat beim Finale. |
| 019 | EventOverview | Handlungsbedarf in Karten, Wettbewerbszeilen in der jeweiligen Farbe. |
| 020 | EventSchedulePage | Spieltag hinter dem Navigationsblock, sodass die Tabs ihre Reihenfolge und Position behalten. |
| 021 | EventLivePanel, Operations | Gemeinsame Wartelistenspalten mit zusätzlichem Wettbewerbstag. Die Zuweisung prüft die aktuellen Bedingungen erneut. |
| 022 | EventLivePanel | Karten mit Wettbewerbsfarbe, Zuweisungsdauer, Eingaben, Tischwechsel, Freigabe und Sperre freier Tische. |
| 023 | EventParticipantsPanel, eventIdentity, SQL-Migration | Teilnahmematrix und erlaubte Pflege bei aktiver Leitung. Plus nur für zulässige neue Zuordnungen. Nach Start bleiben die Teilnehmeridentitäten geschützt. |
| 024 | Leitungsbanner | Abstand zwischen Aktion und Sperrgrund mit Umbruch bei Platzmangel. |
| 025 | EventLivePanel | Vorschau aus dem aktuellen Veranstaltungsstand vor Aktivierung. Filter und Darstellung sind bedienbar, zentrale operative Eingriffe gesperrt. |
| 026 | EventVenuePanel, eventStore | Aktive Halle und aktueller Spielbetrieb oben. Entwurf darunter bearbeiten, speichern, verwerfen oder nach Prüfung übernehmen. Frühere Pläne bleiben im Ereignisverlauf der Veranstaltung. |
| 027 | mockRuntime, TournamentControlPage, SpectatorPage, EventSpectatorPage | Der gemeinsame Plan bestimmt die Tischpositionen der verknüpften Wettbewerbe auch ohne aktive zentrale Leitung. |

## Entscheidungen und Grenzen

- Der bestehende lokale Veranstaltungsdatensatz im synchronisierbaren Arbeitsbereich hält genau einen gespeicherten Entwurf und frühere Pläne mit Zeitpunkt und Mitgliedern. Die Übernahme prüft Revision, Belegung und Kontingente innerhalb des bestehenden Schreibvorgangs. Die zentrale Leitung darf aktiv bleiben. Ein belegter Tisch verhindert den Wechsel. Bei Änderungen des Veranstaltungsstands muss der Entwurf erneut geprüft werden. Keine automatische Übernahme zum Pausenende.
- Der eigene Hallenplan eines Turniers bleibt gespeichert. Ohne Veranstaltungsplan oder nach dem zulässigen Lösen der Verknüpfung gilt wieder dieser Plan. In der Einzelbedienung begrenzen zusätzlich die vorhandenen Turnierplätze, Reservierungen und Fremdbelegungen die Zuweisung. Die zentrale Leitung ordnet physische Tische internen Plätzen zu. Die ältere Cloud-Planungsansicht erhält keine neue operative Leitung.
- Das Beamerlayout wird je Turnier bzw. Veranstaltung im Browserprofil gespeichert. Offene Tabs desselben Profils erhalten Änderungen über das Speicherereignis. Ein separates Gerät hat seine eigene Einstellung. Große Hallen werden abschnittsweise gezeigt. Tabellen wechseln nach 15 Sekunden, Wettbewerbe nach 60 Sekunden. Ein K.-o.-Teilbaum bleibt einen Wettbewerbsslot sichtbar. Beim nächsten Aufruf folgt der nächste Abschnitt.
- Die Migration `supabase/migrations/20261229073718_ep61_membership.sql` vergleicht bei gestarteten Turnieren die Menge der Teilnehmerkennungen. Namenskorrekturen mit unveränderter Identität bleiben möglich. Die Migration wurde am 29.12.2026 produktiv eingespielt. Vor und nach der Migration entsprachen alle 13 automatischen Sicherungen den jeweiligen aktuellen Revisionen und Inhalten. Die Funktion entspricht der getesteten SQL-Datei. Der Trigger ist aktiv, der Workspace-Vertrag bleibt auf Version 2. Die Änderung betrifft ausschließlich das Schema.
- Die Zeitannahme von sieben Minuten je Tischtennissatz, Papierzettel, sportliche Regeln und bestehende Schutzmechanismen bleiben Grundlage. Die praktische Geschwindigkeit beurteilt die Turnierleitung.

## Prüfbericht zu Build 1169

Linux, Node 22.24.0, npm 10.9.4, isoliertes PostgreSQL 17.12 und Headless Chromium. Die lokalen Läufe beziehen sich auf die Änderungen des Entwicklungsbranches gegenüber 28436eb4. Der GitHub-Lauf ist über die Commitansicht zugeordnet.

| Prüfung | Befund |
|---|---|
| Testinfrastruktur | 129 Dateien, den acht Bereichen zugeordnet, keine unklassifizierten Dateien |
| Regression | 792 von 792 Tests bestanden, keine übersprungen |
| TypeScript und Build | Erfolgreich, Vite meldet große Bundles über 500 kB |
| ESLint | 0 Fehler, 32 Warnungen |
| Datenbank | Migrationen, Teilnehmerprüfung, 132 RPC-Snapshots aus acht Turnieren und Arbeitsbereichs-Replay erfolgreich |
| Browser | Erstellung, Onlinebetrieb, EP1.7 einschließlich EP6.1 und Offline-Neustart erfolgreich. Nach der letzten Korrektur der Klickfläche wurde der erweiterte EP1.7-Lauf wiederholt. |
| Freigabe | [Branch-CI 1739](https://github.com/hmiku9457-pixel/OnlineTournament/actions/runs/52414417219) einschließlich isolierter Supabase-Instanz erfolgreich. Die vollständige Prüfung auf main, die Produktionsprüfung und die [Veröffentlichung von Build 1169](https://github.com/hmiku9457-pixel/OnlineTournament/actions/runs/52474445174) waren erfolgreich. |

## Live-Prüfung am 29.12.2026

Ein frisches Chromium-Profil zeigte `v0.2.9 · Build 1169 · 958a7d23`. Versionsdetails, Veranstaltungsliste, Turniererstellung und Rückkehr zur Übersicht funktionierten ohne Seitenfehler. Der Cache des Service Workers entsprach dem Release-Manifest. Die Übersicht ließ sich anschließend offline neu laden. Für diese Prüfung wurden keine produktiven Turniere angelegt oder geändert.

In einem zweiten Profil blieb Build 1168 beim ersten Neuladen aktiv, während der Browser das Update lud. Nach dem Schließen des letzten Fensters der Anwendung und erneutem Öffnen zeigte die Seite Build 1169. Wenn noch die alte Version erscheint, bei bestehender Verbindung neu laden, die Aktualisierung abwarten, nach Abschluss offener Speichervorgänge alle Turnier- und Beamer-Tabs schließen und die Seite erneut öffnen. Die lokalen Websitedaten beibehalten.

## Praktische Abnahme

1. **A01** Empfehlung ändern, Hilfe öffnen, Namenskonflikt korrigieren, Editor oben und unten speichern oder abbrechen.
2. **A02** Kopfzeilen, Statusfarben, Spieltag, Synchronisierung und Versionsdetails mit Maus und Tastatur vergleichen.
3. **A03** Vor Start zurückziehen und rückgängig machen. Lange Namen und Phasenwechsel prüfen. Bei zwei Wettbewerben nur im vorbereiteten Wettbewerb nachmelden.
4. **A04** Einzel- und Veranstaltungsleitung vergleichen. Tische sperren, zuweisen, wechseln und freigeben. Ergebnis per Satz, Gesamtergebnis und Papierweg prüfen. Pausentags und Fehlermeldungen kontrollieren.
5. **A05** Inaktive Vorschau filtern und aktivieren. Kein automatischer Start. Beenden mit belegten und freien Tischen prüfen.
6. **A06** Mehrfachteilnahme, Doppel und Namensgleichheit unter aktiver Leitung testen. Veraltete Zuordnung nach zwischenzeitlichem Start ablehnen.
7. **A07** Acht Tische auf sechs reduzieren. Entwurf speichern und neu laden. Mit aktiver Zuweisung muss der Wechsel gesperrt bleiben. Nach Freigabe übernehmen, Leitung, Wettbewerbslayouts, Prognose, Beamer, Historie und Spielnummern vergleichen.
8. **A08** Raster 3×2, 1×8 und 6×1 mit allen drei Aufteilungen im Vollbild betrachten. Lange Namen, zwei Tabellen und Wechsel aus der letzten Zuschauerreihe prüfen.
9. **A09** Beide Achtelfinalhälften mit 60 Sekunden Abstand und korrekten Nachfolgern zeigen. Zweiten Wettbewerb, Freilose, Rückzüge, Finale und Platz drei prüfen.
10. **A10** Alleinigen, geteilten und fehlenden dritten Platz in Abschluss, Siegerehrung und Druck vergleichen.
11. **A11** In isolierten Testdaten Verbindung unterbrechen, gespeicherten Entwurf und Belegung nach Gerätewechsel und Wiederherstellung kontrollieren.
12. **A12** 1280×720, 1440×900, 1920×1080 und den realen Beamer unter Zeitdruck prüfen. Abweichungen mit Finding, Version, Zoom und Arbeitsschritt festhalten.
