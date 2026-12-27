# Entwicklungspaket 1 – Betrieb und Architektur

Für den aktuellen Hallenbetrieb gelten ergänzend die [Anweisungen zu EP2](ENTWICKLUNGSPAKET_2.md).

**Version 0.2.3 vom 27.12.2026** · [Build 1162](https://github.com/hmiku9457-pixel/OnlineTournament/actions/runs/52084150626) · [Quellstand 3a961b3a](https://github.com/hmiku9457-pixel/OnlineTournament/commit/3a961b3af37eec15cc6c2e8d194d1b503fbbc003)

Die gemeinsame Übersicht ersetzt den früheren Einstieg über Online-Turniere. Der aktuelle Betrieb verwendet veranstaltungsweite Sperren und Sicherungen im Format V2. Eine automatische Migration alter Testformate ist nicht vorgesehen.

## Vor dem ersten Aufruf

1. [Anwendung](https://hmiku9457-pixel.github.io/OnlineTournament/) öffnen. Nach dem Wechsel von einer älteren Version alle offenen Turnier-Tabs schließen und neu öffnen. Die Versionsanzeige muss zum veröffentlichten Build passen.
2. Auf dem Leitungsrechner anmelden. Unter **Veranstaltungen** mit **+ Veranstaltung erstellen** einen Spieltag anlegen. Er darf leer bleiben. Über **+ Turnier erstellen** den ersten Wettbewerb hinzufügen. Einzelturniere ohne gemeinsamen Spieltag lassen sich direkt über **Turnier erstellen** anlegen.
3. **Online** abwarten. Die Hinweise auf ausstehende Änderungen und einen noch nicht bereiten Offline-Neustart müssen verschwinden. Vor dem Halleneinsatz die Beameransicht im selben Browserprofil und die Wiederherstellung mit Testdaten ausprobieren.
4. Eine aktuelle JSON-Datei außerhalb des Browserprofils sichern. Die Datei enthält Namen, Ergebnisse und Teilnehmercodes. Vertraulich aufbewahren. Eine Prüfsumme schützt gegen versehentliche Beschädigung, die Datei ist unverschlüsselt.

## Eine gemeinsame Übersicht

**Alle Turniere** und **Veranstaltungen** sind die Einstiege für alle Leitungsaufgaben. Die Sitzung bestimmt beim Start, welche Daten bearbeitet werden. Nach der Anmeldung lädt die Anwendung das Kontoprofil. Die Turnierleitung muss keinen Speicherort auswählen.

- **Mit Konto** werden neue Turniere und Veranstaltungen zunächst im Browser gesichert und automatisch mit dem Konto abgeglichen. **Abgleich ausstehend** bedeutet, dass die Bestätigung noch fehlt. Erst bei **Online** und **Synchronisiert** an ein anderes Gerät übergeben. In der Leitung dazu **Bearbeitung freigeben** verwenden.
- **Auf diesem Gerät** bedeutet, dass der Bestand ohne Anmeldung im Browser gespeichert wurde. Wer sich später im selben Browserprofil anmeldet, sieht verfügbare Gerätedaten in der Übersicht. Bei gemeinsam genutzten Rechnern sind diese Daten für andere Nutzer des Browserprofils sichtbar.
- **Ins Konto übernehmen** kopiert nach Bestätigung die gesamte Veranstaltung mit ihren Wettbewerben oder ein eigenständiges Einzelturnier. Interne IDs werden neu vergeben. Ergebnisse und verbindliche Spielnummern bleiben erhalten. Die ursprüngliche Fassung bleibt abgemeldet verfügbar. Spätere Änderungen an einer Fassung werden nicht in die andere kopiert. Für den weiteren Betrieb ausschließlich die Kontofassung verwenden.
- Entwürfe und automatische Wiederherstellungspunkte bleiben auf dem Gerät im jeweiligen Profil. Vor dem Abmelden offene Änderungen abgleichen oder extern sichern. Nach einem Kontowechsel fehlen die Daten des vorherigen Kontos in der Ansicht.
- **Freigaben und Verlauf** an der Turnierkarte öffnet die Verwaltung der persönlichen und öffentlichen Links. Für den Beamer auf dem Leitungsrechner die lokale Live-Ansicht im gleichen Browserprofil verwenden. Nur diese kann während einer Netztrennung neue lokale Ergebnisse anzeigen.

## Leitung im laufenden Betrieb

Der Verbindungsstatus steht in der Seitenleiste. **Bearbeitung freigeben** gibt die Schreibsperre zurück und öffnet die Übersicht. **Leitung beenden** beendet dagegen die zentrale Tischsteuerung. Solange Zuweisungen offen sind, nennt die Anwendung die Anzahl. Spiele abschließen oder Zuweisungen aufheben.

- Über **Veranstaltung bearbeiten** ein vorhandenes freies Turnier auswählen oder **+ Turnier erstellen** verwenden. Bei aktiver Leitung lässt sich über **+ Freier Tisch** der Pool erweitern. Ein belegter Tisch bleibt geschützt. Die gemeinsame Warteschlange im **Hallenplan** unterstützt die Auswahl eines Tischs und die direkte Zuweisung.
- Beim Namensabgleich dieselbe oder unterschiedliche Personen bestätigen. Diese Entscheidungen bleiben über das Ende der Leitung hinaus erhalten. Sie beziehen sich auf die Teilnehmer-ID, die Position im Doppel und den bestätigten Namen.
- Im Tischtennis-Ergebnisdialog steht der Cursor in **Gesamtergebnis**. Bei BO3 bedeutet `7 -5 10` aus Sicht der ersten Seite die Sätze 11 zu 7, 5 zu 11 und 12 zu 10. **Enter** oder **Ergebnis prüfen** zeigt zunächst das vorläufige Endergebnis mit sämtlichen Satzpunkten. Erst ein weiteres bewusstes **Enter** oder **Endergebnis bestätigen** speichert es verbindlich und gibt einen belegten Tisch frei. Mit **Ergebnis korrigieren** gelangt man zurück in die Zeileneingabe. Die Vorschau wird nicht gespeichert; Schließen vor der Bestätigung lässt den bisherigen Spielstand bestehen. Die Eingabe einzelner Sätze bleibt verfügbar.
- In der Abschlusskontrolle jede Begegnung prüfen. **Korrigieren** führt zum Ergebnis zurück. Nach einer Änderung braucht die Begegnung einen neuen Prüfhaken. Einzelturnier und Veranstaltung zeigen dieselben offenen Spiele. Der letzte Haken gibt den nächsten regulären Schritt frei. Alternativ **Alle Ergebnisse bestätigen** wählen und die Anzahl noch offener Begegnungen sowie die Folge (Rundenfreigabe, Phasen- oder Turnierabschluss oder ausstehender Stichentscheid) im zweiten Dialog prüfen. Erst **Verbindlich alle bestätigen** setzt jeden offenen Prüfhaken und verwendet denselben Fortschrittscheck wie die Einzelbestätigungen. Ein veralteter, unvollständiger oder ungültiger Prüfstand wird abgelehnt. Abbrechen ändert nichts. Bei einem offenen Schweizer Stichentscheid folgt zuerst die Entscheidung im Einzelturnier. Für eine Runde ausschließlich mit Freilosen gibt es eine ausdrückliche Freigabe.

## Bei einer Störung

| Anzeige | Vorgehen |
|---|---|
| Verbindung verloren | **Offline weiterarbeiten** wählen und im Anwendungsdialog mit **Lokal fortfahren** bestätigen. Mit einer gespeicherten Sitzung lassen sich auch bei ausgefallenem Erstabgleich neue Veranstaltungen anlegen. Vorhandene Stände sind nur soweit verfügbar, wie sie bereits auf dem Gerät liegen. Fehlende Einträge erst nach dem Abgleich beurteilen. |
| Offlinebetrieb | Nur hier weiterarbeiten. Änderungen einschließlich Zuordnung, Verschieben und Löschen bleiben im Browserjournal. Browserdaten erhalten und regelmäßig **Alles sichern** verwenden. |
| Bearbeitung gesperrt | **Turnier ansehen** oder **Veranstaltung ansehen** öffnet die automatisch aktualisierte Ansicht ohne Schreibrechte. Am bisherigen Gerät **Bearbeitung freigeben**, dann hier **Bearbeitung übernehmen** wählen. Bei einem abgestürzten Gerät den Ablauf der Sperre abwarten. Eine belegte Sperre ist kein Netzfehler. |
| Abgleich erforderlich | Zuerst **Alles sichern**. Bei Bedarf lokal weiterarbeiten. Zum Übernehmen der Serverfassung **Serverstand übernehmen** bestätigen. Die lokale Fassung bleibt als Wiederherstellungspunkt verfügbar. Abweichende Ergebnisse anhand von Spielzetteln prüfen. |
| Zugriff gesperrt | Anmeldung und Konto prüfen. Bei einem Kontowechsel den ursprünglichen Arbeitsbereich auf dem ursprünglichen Gerät aufrufen. |

Der Service Worker hält den Programmstand einschließlich JavaScript und CSS vor. Die lokalen Daten liegen in IndexedDB. Ein Neustart ohne Netz setzt vorhandene Browserdaten und eine zuvor eingerichtete Sitzung voraus. Private Fenster, gelöschte Websitedaten, Speichermangel oder ein neuer Rechner können diese Voraussetzungen aufheben. Öffentliche Links zeigen während eines Ausfalls höchstens den letzten veröffentlichten Stand. Die lokalen Live-Fenster für Einzelturnier und Veranstaltung lesen nach einer Änderungsnachricht den neu gespeicherten Stand aus IndexedDB. Dafür müssen sie auf demselben Gerät im selben Browserprofil laufen. Andere Geräte benötigen eine Verbindung.

## Spielnummern und Zuordnung

Jedes Turnier gehört genau einem Nummernkreis. Ein eigenständiges Turnier erhält eine implizite Veranstaltung. Eine ausdrücklich angelegte Veranstaltung kann mehrere Turniere enthalten. Der Nummernkreis besitzt die Felder `numberingActive`, `nextMatchNumber`, `active`, `members` und `assignments`. `active` enthält die Turniere mit bereits vergebenen Nummern.

| Ausgangslage | Entscheidung |
|---|---|
| Inaktives Einzelturnier | Darf einer aktiven oder inaktiven Veranstaltung beitreten. |
| Aktives Einzelturnier, inaktives Ziel | Der vorhandene Nummernkreis zieht unverändert mit um. |
| Aktiver Quellkreis und aktiver Zielkreis | Zusammenführen ist gesperrt. |
| Bereits zugeordnetes Turnier mit aktiven Nummern | Entfernen und Verschieben sind gesperrt. |
| Inaktives Mitglied | Verschieben ist auch während der Leitung möglich, wenn laufende Spiele geschützt bleiben und die aktive Leitung mindestens ein Turnier behält. Beide Veranstaltungen werden zusammen gespeichert. |

Die Vergabe beginnt bei 00001 und endet nach 99999 mit 00000 für das 100.000. Spiel. Danach wird die Änderung abgelehnt. Gruppen und Liga erhalten Nummern für verbindliche Paarungen ab Phasenstart. Im Schweizer System zählen die freigegebenen Runden einschließlich verbindlicher Zusatzspiele. Im K.-o.-System müssen beide Seiten feststehen. Vorschauen, Platzhalter und Freilose erhalten keine Nummer. Für die Identität zählen Spielposition und stabile Teilnehmer-IDs. Eine geänderte Paarung führt zur Stornierung und einer neuen Nummer. Nummern bleiben verbraucht.

## Speichern und Wiederverbinden

- `src/services/localTournamentStorage.ts` schreibt über eine IndexedDB-Transaktion mit Revisionsprüfung. `workspaceState.ts` ordnet Turniere und Paarungen zu. `workspaceJournal.ts` bündelt die betroffenen Dokumente in einem Vorgang mit UUID, Zeitstempel und erwarteter Revision pro Veranstaltung.
- `syncEngine.ts` nutzt `public.event_workspace_v2(p_action, p_body)`. Der Server bestimmt den Eigentümer aus der Sitzung. Die Aktionen sind `read`, `claim`, `renew`, `release` und `commit`. Ein Web Lock begrenzt die Schreibansicht im selben Browserprofil auf einen Tab pro Konto. Der Server sperrt pro Veranstaltung. Ansichten unter `#/live/` schreiben nicht.
- Die Sperre gilt 90 Sekunden nach Serverzeit. Im Normalbetrieb stößt der Client den nächsten Abgleich nach 15 Sekunden an. Nach Netzfehlern versucht er ihn nach fünf Sekunden erneut. Token, Gerät, Sitzung und Sperrgeneration schützen gegen verspätete Schreibzugriffe.
- Bei der Rückkehr prüft der Client die Serverrevision, den Hash des zuletzt bestätigten Standes und die Belege der offenen Vorgänge. Der letzte Versuch enthält Vorgangs-ID, Zielrevision und Zeit. Die letzte Bestätigung enthält Serverrevision, Hash und Serverzeit. Die Uhrzeit entscheidet keinen Konflikt.
- Eine verlorene Antwort wird anhand des Belegs erkannt. Ein erneuter Import verwendet für den betroffenen Umfang die gesicherte Ausgangsrevision und prüft bereits bestätigte Vorgänge erneut.
- Jeder unabhängige Nummernkreis wird separat geprüft. Mehrere Wettbewerbe einer Veranstaltung teilen denselben Stand. Eine Verschiebung verbindet Quelle und Ziel, auch über weitere Verschiebungen hinweg. Eine abweichende Zuordnung auf dem Server kann eine weitere Veranstaltung einbeziehen.
- Der Client überträgt die freigegebenen Änderungen gemeinsam. Konflikte bleiben mit den betroffenen Namen sichtbar. **Offline weiterarbeiten** behält die lokale Fassung zur weiteren Bearbeitung. **Serverstand übernehmen** ersetzt nach **Stand übernehmen** nur die angezeigte Gruppe. Andere Veranstaltungen behalten ihren eigenen Stand. Der Server prüft Eigentümer, Sperrgeneration und Revisionen in stabiler Reihenfolge. Eine abgelehnte Teiländerung verwirft die gesamte Transaktion. Bei einer Abweichung bleiben die Fassungen getrennt. Es gibt keine automatische Umnummerierung.
- `tournament_private.online_events` enthält das Veranstaltungsdokument und Löschmarkierungen. `online_event_members` bildet die Zuordnung ab. `online_tournaments` enthält sportliche Einzelstände. `online_event_leases`, `online_event_operations` und `online_match_numbers` halten Sperren, Belege und Spielnummern. Die privaten Tabellen erlauben keine direkten Browserzugriffe. Änderungen des Nummerierungsflags allein erzeugen keinen zweiten sportlichen Revisionssicherungspunkt.

## Transport und Wiederherstellung

`online-tournament-workspace` mit `formatVersion: 2` enthält Anwendungsstand, Sicherungs-ID, Erstellungszeit, Ausgangsveranstaltungen, Dokumente, Synchronisationsjournal und SHA-256 über den kanonischen JSON-Inhalt ohne Integritätsfeld. Offene Vorgänge ziehen alle direkt und indirekt verbundenen Veranstaltungen in den Export. Die enthaltenen Einzelturnier-Snapshots haben eine eigene interne Versionsnummer. Jede aufgeführte Veranstaltung muss vorhanden sein oder durch eine nachvollziehbare ausstehende Löschung erklärt werden. Bei einem Fehler wird der Import als Ganzes verworfen. Sitzungs- und Sperrtoken gehören nicht in die Datei.

- **Identisch wiederherstellen** übernimmt freie IDs im lokalen Profil. Vorhandene Turniere bleiben geschützt.
- **Als unabhängige Kopie importieren** vergibt neue Identitäten. Geeignet für Testläufe oder eine getrennte Wiederherstellung.
- **Online-Veranstaltung fortsetzen** erfordert das ursprüngliche Konto und einen Online-Arbeitsbereich ohne konkurrierende offene Änderungen der betroffenen Veranstaltungen. Der Abgleich prüft die mitgebrachte Änderungskette.
- **Notfallwechsel im Offlinebetrieb** ist ab Version 0.2.4 im vorbereiteten ursprünglichen Konto möglich. Die [Anleitung zu EP2](ENTWICKLUNGSPAKET_2.md) beschreibt den Ablauf.
- Unter **Automatische Wiederherstellungspunkte** stehen bis zu fünf lokale Stände zum Export bereit. Sie entstehen unter anderem vor dem Offlinewechsel, relevanten Zuordnungs- und Phasenänderungen, bei Konflikten und vor einer Übernahme. Der getrennte [externe Datenbankexport](DISASTER_RECOVERY.md) erfordert eigene Konfiguration.

## Abnahme und Grenzen

[Prüflauf des Entwicklungszweigs](https://github.com/hmiku9457-pixel/OnlineTournament/actions/runs/52027572175) und [Veröffentlichung von Build 1161](https://github.com/hmiku9457-pixel/OnlineTournament/actions/runs/52028189564) bestanden jeweils 731 Tests in 127 Dateien. Die Datenbankprüfungen umfassten 132 Stände aus acht Turnieren, einen Wechsel zwischen Veranstaltungen mit zwölf Spielnummern und eine isolierte Supabase-Instanz mit Auth und PostgREST. Chromium prüfte unter anderem zwei lokale Live-Fenster bei Netzausfall, die Abschlusskontrolle, den Lesemodus und einen Konflikt parallel zu einem erfolgreichen Abgleich. Der Produktionsaudit meldete keine Schwachstellen. Lint meldete 27 Warnungen und keine Fehler. Nach der Veröffentlichung wurden Commit, HTML, Service Worker und alle Dateien des Release-Manifests geprüft. Für EP 1.7 gab es keine Migration in der Produktivdatenbank.

EP 1.8: [Prüflauf des Entwicklungszweigs](https://github.com/hmiku9457-pixel/OnlineTournament/actions/runs/52083434183) und [Veröffentlichung von Build 1162](https://github.com/hmiku9457-pixel/OnlineTournament/actions/runs/52084150626) bestanden je 736 Tests in 127 Dateien sowie die isolierten PostgreSQL- und Supabase-Prüfungen (132 Snapshot-Stände). Der erweiterte Chromium-Test prüft die vorläufige Zeileneingabe, das zweite Enter, Korrektur, Abbrechen, einen veralteten Sammeldialog, dieselben Prüfhaken in beiden Leitungsansichten, den Offlinebetrieb und den Turnierabschluss nach Neustart. Zusätzliche lokale Browserproben bestätigten die Zeileneingabe im Einzelturnier bei BO1 und BO5. Der Produktionsaudit meldete keine Schwachstellen. Lint: 27 bestehende Warnungen, keine Fehler. Keine neuen Abhängigkeiten, keine Migrationen oder Änderungen produktiver Turnierdaten. Release-Manifest, HTML und Service Worker wurden im Deployment geprüft.

Vor dem ersten Turniereinsatz den [manuellen Abnahmelauf](ONLINE_ACCEPTANCE_TEST.md) mit zwei Geräten und Beamer durchführen. Unterschiedliche Geräte können während einer Netztrennung unabhängig weiterarbeiten. Der Abgleich erkennt konkurrierende Stände. Das Zusammenführen widersprüchlicher Ergebnisse bleibt Aufgabe der Leitung. Öffentliche Live-Ansichten benötigen Netz. Es gibt keine Zusage für unbegrenzte Offline-Dauer oder Datenmengen.
