# Entwicklungspaket 1 – Betrieb und Architektur

**Veröffentlicht am 26.12.2026** · [Build 77356478](https://github.com/hmiku9457-pixel/OnlineTournament/commit/77356478dd89d78701a2c350f19f56b817689724) · [Prüfung und Deployment](https://github.com/hmiku9457-pixel/OnlineTournament/actions/runs/51947691785)

Für Version 0.2.0 gelten die folgenden Regeln. Frühere Konzepte zur rein lokalen zentralen Leitung, zu getrennten Online-Sperren je Einzelturnier und zum Sicherungsformat V1 sind historisch. Eine automatische Übernahme alter Teststände ist nicht vorgesehen.

## Vor dem ersten Aufruf

1. [Anwendung](https://hmiku9457-pixel.github.io/OnlineTournament/) öffnen. Nach dem Wechsel von einer älteren Version alle offenen Turnier-Tabs schließen und neu öffnen. Die Versionsanzeige muss zum veröffentlichten Build passen.
2. Auf dem Leitungsrechner anmelden und unter **Online-Turniere** den **Online-Arbeitsbereich** öffnen. Eine Veranstaltung kann leer angelegt werden. Eine lokale Veranstaltung bleibt im lokalen Profil. Zum Wechsel zwischen Profilen dient der Export mit anschließendem Import als Kopie.
3. **Online** abwarten. Die Hinweise auf ausstehende Änderungen und einen noch nicht bereiten Offline-Neustart müssen verschwinden. Vor dem Halleneinsatz die Beameransicht im selben Browserprofil und die Wiederherstellung mit Testdaten ausprobieren.
4. Eine aktuelle JSON-Datei außerhalb des Browserprofils sichern. Die Datei enthält Namen, Ergebnisse und Teilnehmercodes. Vertraulich aufbewahren. Eine Prüfsumme schützt gegen versehentliche Beschädigung, die Datei ist unverschlüsselt.

## Bei einer Störung

| Anzeige | Vorgehen |
|---|---|
| Verbindung verloren | **Offline weiterarbeiten** wählen und den Hinweis bestätigen. Voraussetzung ist ein bereits vollständig geladener Arbeitsbereich auf dem Gerät. |
| Offlinebetrieb | Nur hier weiterarbeiten. Änderungen einschließlich Zuordnung, Verschieben und Löschen bleiben im Browserjournal. Browserdaten erhalten und regelmäßig **Alles sichern** verwenden. |
| Bearbeitung gesperrt | Die andere Leitung soll freigeben. Bei einem abgestürzten Gerät den Ablauf der Sperre abwarten. Eine belegte Sperre ist kein Netzfehler. |
| Abgleich erforderlich | Zuerst **Alles sichern**. Bei Bedarf lokal weiterarbeiten. Zum Übernehmen der Serverfassung **Serverstand übernehmen** bestätigen. Die lokale Fassung bleibt als Wiederherstellungspunkt verfügbar. Abweichende Ergebnisse anhand von Spielzetteln prüfen. |
| Zugriff gesperrt | Anmeldung und Konto prüfen. Bei einem Kontowechsel den ursprünglichen Arbeitsbereich auf dem ursprünglichen Gerät aufrufen. |

Der Service Worker hält den Programmstand einschließlich JavaScript und CSS vor. Die lokalen Daten liegen in IndexedDB. Ein Neustart ohne Netz setzt vorhandene Browserdaten und eine zuvor eingerichtete Sitzung voraus. Private Fenster, gelöschte Websitedaten, Speichermangel oder ein neuer Rechner können diese Voraussetzungen aufheben. Öffentliche Links zeigen während eines Ausfalls höchstens den letzten veröffentlichten Stand. Eine Beameransicht im selben Profil kann über lokale Änderungsbenachrichtigungen weiterlaufen.

## Spielnummern und Zuordnung

Jedes Turnier gehört genau einem Nummernkreis. Ein eigenständiges Turnier erhält eine implizite Veranstaltung. Eine ausdrücklich angelegte Veranstaltung kann mehrere Turniere enthalten. Der Nummernkreis besitzt die Felder `numberingActive`, `nextMatchNumber`, `active`, `members` und `assignments`. `active` enthält die Turniere mit bereits vergebenen Nummern.

| Ausgangslage | Entscheidung |
|---|---|
| Inaktives Einzelturnier | Darf einer aktiven oder inaktiven Veranstaltung beitreten. |
| Aktives Einzelturnier, inaktives Ziel | Der vorhandene Nummernkreis zieht unverändert mit um. |
| Aktiver Quellkreis und aktiver Zielkreis | Zusammenführen ist gesperrt. |
| Bereits zugeordnetes Turnier mit aktiven Nummern | Entfernen und Verschieben sind gesperrt. |
| Inaktives Mitglied | Verschieben ist bei beendeter zentraler Leitung möglich. Beide Veranstaltungen werden zusammen gespeichert. |

Die Vergabe beginnt bei 00001 und endet nach 99999 mit 00000 für das 100.000. Spiel. Danach wird die Änderung abgelehnt. Gruppen und Liga erhalten Nummern für verbindliche Paarungen ab Phasenstart. Im Schweizer System zählen die freigegebenen Runden einschließlich verbindlicher Zusatzspiele. Im K.-o.-System müssen beide Seiten feststehen. Vorschauen, Platzhalter und Freilose erhalten keine Nummer. Für die Identität zählen Spielposition und stabile Teilnehmer-IDs. Eine geänderte Paarung führt zur Stornierung und einer neuen Nummer. Nummern bleiben verbraucht.

## Speichern und Wiederverbinden

- `src/services/localTournamentStorage.ts` schreibt über eine IndexedDB-Transaktion mit Revisionsprüfung. `workspaceState.ts` ordnet Turniere und Paarungen zu. `workspaceJournal.ts` bündelt die betroffenen Dokumente in einem Vorgang mit UUID, Zeitstempel und erwarteter Revision pro Veranstaltung.
- `syncEngine.ts` nutzt `public.event_workspace_v2(p_action, p_body)`. Der Server bestimmt den Eigentümer aus der Sitzung. Die Aktionen sind `read`, `claim`, `renew`, `release` und `commit`. Ein Web Lock begrenzt die Schreibansicht im selben Browserprofil auf einen Tab pro Konto. Der Server sperrt pro Veranstaltung. Ansichten unter `#/live/` schreiben nicht.
- Die Sperre gilt 90 Sekunden nach Serverzeit. Im Normalbetrieb stößt der Client den nächsten Abgleich nach 15 Sekunden an. Nach Netzfehlern versucht er ihn nach fünf Sekunden erneut. Token, Gerät, Sitzung und Sperrgeneration schützen gegen verspätete Schreibzugriffe.
- Bei der Rückkehr prüft der Client die Serverrevision, den Hash des zuletzt bestätigten Standes und die Belege der offenen Vorgänge. Der letzte Versuch enthält Vorgangs-ID, Zielrevision und Zeit. Die letzte Bestätigung enthält Serverrevision, Hash und Serverzeit. Die Uhrzeit entscheidet keinen Konflikt.
- Eine verlorene Antwort wird anhand des Belegs erkannt. Bei unveränderter Basis werden die ausstehenden Vorgänge gemeinsam übertragen. Der Server prüft Eigentümer, Sperrgeneration und Revisionen in stabiler Reihenfolge. Eine abgelehnte Teiländerung verwirft die gesamte Transaktion. Bei einer Abweichung bleiben die Fassungen getrennt. Es gibt keine automatische Umnummerierung.
- `tournament_private.online_events` enthält das Veranstaltungsdokument und Löschmarkierungen. `online_event_members` bildet die Zuordnung ab. `online_tournaments` enthält sportliche Einzelstände. `online_event_leases`, `online_event_operations` und `online_match_numbers` halten Sperren, Belege und Spielnummern. Die privaten Tabellen erlauben keine direkten Browserzugriffe. Änderungen des Nummerierungsflags allein erzeugen keinen zweiten sportlichen Revisionssicherungspunkt.

## Transport und Wiederherstellung

`online-tournament-workspace` mit `formatVersion: 2` enthält Anwendungsstand, Sicherungs-ID, Erstellungszeit, Ausgangsveranstaltungen, Dokumente, Synchronisationsjournal und SHA-256 über den kanonischen JSON-Inhalt ohne Integritätsfeld. Offene Vorgänge ziehen alle direkt und indirekt verbundenen Veranstaltungen in den Export. Die enthaltenen Einzelturnier-Snapshots haben eine eigene interne Versionsnummer. Sitzungs- und Sperrtoken gehören nicht in die Datei.

- **Identisch wiederherstellen** übernimmt freie IDs im lokalen Profil. Vorhandene Turniere bleiben geschützt.
- **Als unabhängige Kopie importieren** vergibt neue Identitäten. Geeignet für Testläufe oder eine getrennte Wiederherstellung.
- **Online-Veranstaltung fortsetzen** erfordert das ursprüngliche Konto und einen Online-Arbeitsbereich ohne eigene ausstehende Änderungen. Der Abgleich prüft die mitgebrachte Änderungskette.
- Unter **Automatische Wiederherstellungspunkte** stehen bis zu fünf lokale Stände zum Export bereit. Sie entstehen unter anderem vor dem Offlinewechsel, relevanten Zuordnungs- und Phasenänderungen, bei Konflikten und vor einer Übernahme. Der getrennte [externe Datenbankexport](DISASTER_RECOVERY.md) erfordert eigene Konfiguration.

## Abnahme und Grenzen

Die Freigabe umfasste 693 automatisierte Tests, 132 wiedergegebene Turnierstände, die SQL-Prüfungen, die Erstellung und Wiederherstellung im Browser sowie einen Neustart des fertigen Builds ohne Netz. Der Test für den neuen Arbeitsbereich leitete simulierte HTTP-Aufrufe an eine isolierte PostgreSQL-Datenbank. Er prüfte auch den zweiten Tab, zwei offline angelegte Veranstaltungen und eine verlorene Antwort. Die Tests erzeugen keine Live-Turniere.

Vor dem ersten Turniereinsatz den [manuellen Abnahmelauf](ONLINE_ACCEPTANCE_TEST.md) mit zwei Geräten und Beamer durchführen. Unterschiedliche Geräte können während einer Netztrennung unabhängig weiterarbeiten. Der Abgleich erkennt konkurrierende Stände. Das Zusammenführen widersprüchlicher Ergebnisse bleibt Aufgabe der Leitung. Öffentliche Live-Ansichten benötigen Netz. Es gibt keine Zusage für unbegrenzte Offline-Dauer oder Datenmengen.
