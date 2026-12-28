# Entwicklungsstand und Freigabegrenzen

Die ursprüngliche 0.1–0.5-Roadmap beschrieb eine normalisierte Serverarchitektur. Der aktuelle Testbetrieb verwendet stattdessen versionierte, eigentümergebundene Snapshots. Maßgeblich sind die folgenden Phasen:

| Phase | Aktueller Funktionsumfang |
|---|---|
| 1 | Turniererstellung, lokale Engine, sportliche Invarianten |
| 2 | Datenbankvalidierung, Revisionskonflikte, Paarungs- und Ergebnisschutz |
| 3 | Exklusive Workspace-Lease, begrenzte und bedingte Polling-Anfragen |
| 4 | Turnierleitung, Zuweisung, Abschlusskontrolle, Ergebniskorrektur |
| 5 | Private Spielerlinks, QR, persönliche Ranglisten, Aufrufe, Ergebnisvorschläge |
| 6 | Freiwillige Zuschauerprojektionen, Hallenanzeige, Phasenfilter |
| 7 | Eigentümerisolation, Speicherbelege, Checkpoints, lokale Notfallwiederherstellung |
| 8 | Reproduzierbare Turniersimulationen, Browser- und SQL-Integration, parallele Testdatenbank-Lesezugriffe |
| 9 | Dokumentierte Abnahme, CI-Gates, Betriebsgrenzen und reale Pilotprüfung |
| 10 | Unabhängige Gruppen-/Ligapaarungen, Schutz vor falschen Spielidentitäten, begrenzte wirksame Spieleränderungen |
| 11 | Betriebsdiagnose, bestätigte Sicherung direkt aus Turnierleitung, optional verschlüsselte externe Sicherung |
| 12 | Regressionen, Performanceprüfung und Fehlerbehandlung |

Eine Implementierung gilt erst nach erfolgreicher CI als automatisch geprüft. Ein grüner Build ist keine Freigabe für echte Veranstaltungen. Die reale Pilotprüfung ist gesondert durchzuführen (siehe [Abnahme](ONLINE_ACCEPTANCE_TEST.md)).

## Nicht Teil der aktuellen Freigabe
- Mehrere Bearbeiterkonten und fein abgestufte Schiedsrichter-/Helferrollen.
- Vollständige serverseitige Turnierengine statt Snapshot-Validierung.
- Hintergrund-Push, automatisches Zusammenführen widersprüchlicher Offlineänderungen und produktive Lastgarantien.
- Automatischer Rollback auf alte Online-Revisionen (würde abhängige Spielstände gefährden).

Details des externen Sicherungsworkflows: [Notfallbetrieb](DISASTER_RECOVERY.md). Externe Sicherungen sind erst nach Konfiguration und nachgewiesener Wiederherstellung aktiv. API-weite Drosselung und vollständige unabhängige Qualifikationsberechnung sind offene Infrastruktur-/Architekturaufgaben.


## Entwicklungspaket 3.1 · 28.12.2026

[Version 0.2.6 und Abnahmeplan](ENTWICKLUNGSPAKET_3_1.md) · [Build 1166](https://github.com/hmiku9457-pixel/OnlineTournament/actions/runs/52192996562). 769 von 769 Tests bestanden. Sportliche Stichentscheide, doppelte Rückzüge im K.-o., Platzierungen und Hinweise zur Startkontrolle sind veröffentlicht. Die manuelle Abnahme steht aus.

## Entwicklungspaket 3 · 27.12.2026

[Build 1165](https://github.com/hmiku9457-pixel/OnlineTournament/actions/runs/52157202526) ergänzte die sportlichen Regeln für Start, Rückzüge, Gleichstände und Phasenwechsel. EP3.1 greift die Befunde aus der Abnahme auf.

## Entwicklungspaket 2.5 · 27.12.2026

[Zusatzpaket Testinfrastruktur](ENTWICKLUNGSPAKET_2_5.md) abgeschlossen, [Build 1164](https://github.com/hmiku9457-pixel/OnlineTournament/actions/runs/52124220844) veröffentlicht. 740/740 Tests, unveränderte fachliche Abdeckung und vollständige Pflicht-CI. Ab jetzt gilt die [vierstufige Teststrategie](../AGENTS.md). EP3 und der restliche Ortsturnierplan bleiben unverändert.

## Entwicklungspaket 2 · 27.12.2026

[Version 0.2.4](ENTWICKLUNGSPAKET_2.md) · [Build 1163](https://github.com/hmiku9457-pixel/OnlineTournament/actions/runs/52120960296). Die zentrale Turnierleitung und die Einzelansicht arbeiten mit verbindlichen Personenzuordnungen und physischen Hallentischen. Der Server prüft die Belegung vor dem Speichern. Geräteübergabe und Offline-Fortsetzung sind Teil der [technischen Prüfungen](DEVELOPMENT.md). Der manuelle Kurztest auf den Einsatzgeräten wurde laut Turnierleitung vollständig bestanden. Die Hallenprobe bleibt offen.

Spielzettel, Beamerlayout und die spätere Einsatzfreigabe bleiben eigene Schritte.

## Entwicklungspaket 1 – 27.12.2026

[Version 0.2.3](ENTWICKLUNGSPAKET_1.md) schließt EP 1.8 technisch ab: F15 explizite Endergebnisbestätigung bei der Zeileneingabe und F18 abgesicherte Sammelbestätigung in beiden Abschlusskontrollen. [Build 1162](https://github.com/hmiku9457-pixel/OnlineTournament/actions/runs/52084150626) ist veröffentlicht. Der manuelle Nachtest von EP 1.8 war laut Turnierleitung erfolgreich.

Zurückgestellt ohne Blockierung von EP 2:
- F16: visuelle Integration der Onlineanzeige in die Seitenleiste (späteres UI-Paket).
- F17: kompakte einzeilige Ergebniseingabe im Einzelturnier (späteres UI-Paket).
- F19: nachvollziehbarer Vergleich konkreter Konfliktursachen und Änderungen (zukünftige Synchronisierungsverbesserung).
- F20: kompaktes anklickbares Warnsymbol oder zugänglicher Hinweis bei Belegung, die das Ende der Leitung verhindert (späteres UI-Paket).

[Version 0.2.2](ENTWICKLUNGSPAKET_1.md) stabilisiert mit EP 1.7 die Veranstaltungsleitung und die Wiederherstellung. Build 1161 ist veröffentlicht. Die [praktische Endabnahme](ONLINE_ACCEPTANCE_TEST.md) mit zwei Geräten und Beamer steht aus.

[Version 0.2.1](ENTWICKLUNGSPAKET_1.md) vereinheitlicht die Übersichten und die Erstellung. Die Sitzung steuert den automatischen Abgleich. Gerätedaten lassen sich gezielt ins Konto übernehmen. Nächste Freigabestufe ist der [Praxistest](ONLINE_ACCEPTANCE_TEST.md).

Version 0.2.0 führte die zentrale Speicherung von Veranstaltungen, persistente Spielnummern, gemeinsame Sperren, bestätigte Offline-Arbeit, atomare Mehrveranstaltungsänderungen, portable Sicherungen und die neue Veröffentlichungskette ein. Die folgenden Zwischenstände dokumentieren den früheren Ausbau.

## Veranstaltungs-Ausbau (Stand 02.12.2026)
- 18: Lokale Live-Zeitprognose; zukünftige Runden und Inline-Pausen bleiben Schätzungen.
- 19: Lokale gemeinsame Zuschaueransicht; kein geräteübergreifender Veranstaltungsstream.
- 20: Automatisierte Generalprobe mit sechs Wettbewerben, Wiederherstellung und UI-Regressionen; reale Generalprobe ausstehend.
- 21: Lokale Gesamtveranstaltungssicherung und Wiederherstellung mit Journal; keine Cloud-Gesamtsicherung.
- 22: Online-Veranstaltungsdefinitionen mit Eigentümerprüfung, Revision, eindeutigen Mitgliedschaften und Hallenplan in Supabase; zentrale Cloud-Spielsteuerung noch nicht freigegeben. Bestehende browserlokale Online-Zuordnungen werden nur explizit übernommen.
- 23: Integrationstests für die Cloud-Definition; veranstaltungsweite Online-Lease, atomare sportliche Mehrturnier-Schreiboperationen, geräteübergreifende Live-Zuschaueransicht und Produktionsabnahme bleiben offen. Keine Freigabe auf Basis eines grünen Builds.

## Veranstaltungserstellung und Teilnehmer (13.12.2026)
- 24: Leere Veranstaltungen und integrierter Erstellungsassistent; Online-Leerzustand benötigt Migration 20261226122704.
- 25: Aufklappbare Planungs-/Prognosedetails und direkte Navigation.
- 26: Lokaler gemeinsamer Teilnehmerbestand mit expliziter Identitätszuordnung, Einzelmeldungen und Übernahme in die vorhandene Konfliktprüfung bei Aktivierung der zentralen Leitung. Online-Liste zunächst schreibgeschützt. Änderungen am Veranstaltungsbestand nur bei inaktiver zentraler Leitung.
- 27: Lokale Doppelbildung, zufällige Paarung und Auflösen vor Turnierstart. Keine Änderung der laufenden Turnierregeln.
- Mehrgeräteabnahme und produktive Cloud-Teilnehmermutation bleiben offen.
