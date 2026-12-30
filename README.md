# OnlineTournament

A public, browser-based tournament platform with a primary focus on table tennis and a generic stage architecture for future sports.

## Product goals

- Open registration for organizers.
- Singles and doubles.
- Round robin, groups, Swiss and single-elimination knockout formats.
- Multi-stage combinations such as **Swiss → Top 8 knockout** and **Groups → knockout**.
- Automatic format recommendations based on participant count, tables and desired minimum matches.
- Automatic draw, scheduling and table assignment with manual override.
- Logical venue areas and preferred/strict group-to-table assignments.
- Live set scoring via a shared match code.
- Final result confirmation via one player code per side.
- Responsive spectator mode for desktop and mobile.
- Tablet-oriented scoring UI.
- Printable schedules through browser print styles.
- PWA shell/offline fallback, while online connectivity remains the normal operating mode.

## Current status

Version **0.2.12** · [GitHub Pages](https://hmiku9457-pixel.github.io/OnlineTournament/) · [Build 1175](https://github.com/hmiku9457-pixel/OnlineTournament/actions/runs/52777461273)

[EP7.3.1](https://github.com/hmiku9457-pixel/OnlineTournament/commit/0e9b55238c8a154b3df31b8cef74b2e336f28118) preserves title and qualification decisions when an event backup is restored as an independent copy. Older copies with reordered participant IDs now show the original winners without a new draw.

[EP7.2.1](https://github.com/hmiku9457-pixel/OnlineTournament/commit/75eace128cc7ff5abbff1bcc6e5595e8750eb006) fixes first-time result entry for an open knockout match when an independent later round has started. Organizers can confirm two distinct entrants with the same name as doubles partners. The projector now labels the Sonneborn–Berger score as SB.

EP6.3 adapts the projector view to the hall layout. It displays the current tables, eligible upcoming matches, standings and knockout rounds for individual tournaments and multi-competition events. See the [EP6.3 implementation report and on-site checklist](docs/ENTWICKLUNGSPAKET_6_3.md).

EP6 brings the tournament wizard, event overview and hall controls together with match assignment timers, a shared-table forecast, awards and a rotating projector view. New table tennis plans default to seven minutes per set. The on-site rehearsal is pending. See the [EP6 implementation report and 19 acceptance scenarios](docs/ENTWICKLUNGSPAKET_6.md).

EP4 adds blank A4 match slips and direct match number lookup. The hall plan remains the primary way to enter results. Tables become available once the browser has stored the result locally. See the [EP4 report and acceptance checklist](docs/ENTWICKLUNGSPAKET_4.md) and [recovery guide](docs/DISASTER_RECOVERY.md).

EP3.1 adds deciding games and separate round-robin tiebreakers alongside the default draw of lots. When both entrants withdraw from one semifinal, the other semifinal decides first and second place. The [EP3.1 report and acceptance checklist](docs/ENTWICKLUNGSPAKET_3_1.md) cover the previous release.

EP2 coordinates physical tables and individual players across singles and doubles. One organizer controls the event at a time. A planned handover verifies pending results before releasing the event. An external V2 backup can continue the event offline on a prepared replacement device using the same account. EP2 passed the organizer’s manual acceptance checks. The on-site rehearsal is still pending. EP2.5 adds test diagnostics and targeted checks without changing application behavior.

- [Gerätewechsel, Hallenbetrieb und Prüfnachweise](docs/ENTWICKLUNGSPAKET_2.md)
- [Manueller Kurztest](docs/ONLINE_ACCEPTANCE_TEST.md)
- [Betrieb, Nummernkreise und Offline-Abgleich](docs/ENTWICKLUNGSPAKET_1.md)
- [EP2.5 Testinfrastruktur und Prüfbericht](docs/ENTWICKLUNGSPAKET_2_5.md)
- [Development and release checks](docs/DEVELOPMENT.md)

## Stack

- React + TypeScript
- Vite
- Supabase Auth / PostgreSQL / Realtime / RLS
- Vitest
- GitHub Actions + GitHub Pages

## Quick start

```bash
npm ci
npm run dev
```

Use Node 22.24.0 and npm 10.9.4. Local tournaments use IndexedDB. For online development configure a test project in .env.local.

## Tournament model

```text
Tournament
└── Competition (Singles / Doubles)
    ├── Stage 1: Groups / Swiss / Round Robin
    ├── Stage 2: Knockout

```

This avoids hard-coding combinations and supports Swiss → knockout as a first-class workflow.

## Scoring workflow

```text
Match code
   ↓
unlock this match
   ↓
enter completed sets live
   ↓
FINISHED
   ↓
player code from side A + side B
   ↓
CONFIRMED
   ↓
official standings / advancement
```

In doubles, one valid player code from each pair is sufficient.

## Important security note

Tournament backups can include player names, codes and scores. Keep files private. Public links have separate access rules. See [Access model](docs/ACCESS_MODEL.md).

## License

MIT

## Turniere und Veranstaltungen

Ohne Anmeldung speichert die Anwendung Daten in IndexedDB. Mit Anmeldung verwendet sie einen lokalen Speicher je Konto und gleicht Änderungen automatisch mit Supabase ab. Über **Ins Konto übernehmen** lässt sich ein vorhandener Gerätebestand als unabhängige Kopie ins Konto übertragen.

### Ansichten

- Gemeinsame Turniererstellung und Veranstaltungsübersicht
- Turnierdetail → Turnierleitung
- Turnierleitung mit Übersicht, Spielen, Teilnehmern, Phasen und Tischen
- Spieleransicht
- Zuschauer-/Liveansicht
- Tablet-Ergebniseingabe

Die Turnierleitung speichert Spiele und Tischbelegung gemeinsam mit den Veranstaltungsdaten.


## Lokale Funktionen und Prototypen

Der Turnier-Wizard unterstützt optional einen Hallenplan im Grunddaten-Schritt.
Standardmäßig liegen alle Tische in einer Reihe. Im Editor sind beliebige
zusätzliche Reihen/Spalten, Tausch von Tischpositionen, Freiflächen sowie
Turnierleitung im Raster oder an einer Außenseite möglich. Nur aktivierte
Hallenpläne werden mit dem lokalen Turnier gespeichert und rechts neben den
Tischkarten der Turnierleitung angezeigt.

Nach Abschluss des Turniers erscheint in der Turnierleitung der Tab
**Endplatzierungen**. Frühere Gruppenplatzierungen werden bewusst nicht zu
einem künstlichen globalen Gesamtrang umgerechnet.

Doppel-K.-o. und Platzierungs-/Trostrunde sind aus der Auswahl für neue
Turniere entfernt. Eine Übernahme älterer Teststände ist nicht vorgesehen.

### Hallenlayout und Teilnehmer vor dem Start

Im Wizard unter **Grunddaten** ist der Hallenlayout-Editor standardmäßig eingeblendet. Das anfängliche Raster hat **10 × 3 Felder**; bei mehr als 30 Tischen wird es nach unten vergrößert. Der Schalter **Hallenlayout verwenden** entscheidet, ob der Plan mit dem lokalen Turnier gespeichert und in der Tischübersicht angezeigt wird. Der Editor bleibt unabhängig vom Schalter sichtbar.

Unter **Turnierleitung → Teilnehmer** können vor dem **ersten Turnierstart** weitere Einzelspieler beziehungsweise Doppelpaare nachgemeldet werden. Bereits registrierte Namen werden erkannt, ein Spielercode wird automatisch vergeben. Vor Turnierstart zurückgezogene Spieler bleiben zur Nachvollziehbarkeit im Teilnehmerverzeichnis stehen, gehören aber nicht mehr zu Gruppen, K.-o.-Startplätzen oder offenen Spielpaarungen. Nach Turnierstart sind Nachmeldungen gesperrt; für Rückzüge gelten dann weiterhin die Wettkampf-/Walkover-Regeln.

### Lokaler Betriebsmodus (ohne Datenbank)

Die Turnierleitung arbeitet weiterhin mit IndexedDB. Laufende Spiele können an einen anderen Tisch verlegt oder mitsamt Satzergebnissen wieder in die Warteschlange gesetzt werden. Während einer Pause sind neue Tischzuweisungen gesperrt. Der neue Tab **Protokoll** dokumentiert lokale Änderungen; bei der neuesten Korrektur kann der vorherige Endstand wiederhergestellt werden, solange die Folgephase noch nicht gestartet ist.

**Codes im Prototyp:** Der Match-Code wird für jede Partie aus ihrer ID abgeleitet; der Spielercode stammt aus den Teilnehmerdaten beziehungsweise aus einer lokalen Testnummer. Das ist ausschließlich ein Testmechanismus und **kein Produktions-Sicherheitsmodell**. Vor einem Go-live sind Authentifizierung, serverseitige Autorisierung und sichere zufällige Codes erforderlich. Die lokale Audit-Historie ist nicht manipulationssicher.


### Turnierleitung – lokale UX-Erweiterungen (Oktober 2026)

Der Hallenlayout-Editor hat weiterhin ein 10×3-Ausgangsraster. „Freifläche setzen“ markiert einen Laufweg; ein erneuter Klick auf die Markierung mit aktivem Werkzeug entfernt ihn. Eine echte Server-/Datenbankanbindung ist nicht nötig.

Bei Tischtennis dient die feste Satzdauer von **15 Minuten** als Planungsannahme. Bei zeitbasierten Sportarten werden eine verpflichtende **Spieldauer in Minuten** und optional die **Pause zwischen Spielen am selben Platz** erfasst. Die Zeiterfassung und Eingabe sportartspezifischer Ergebnisse (z. B. Tore statt TT-Satzpunkte) bleibt eine spätere Erweiterung; die neuen Werte dienen vorerst der Planung und Zuweisung im lokalen Prototyp.

Bei einem Best-of-3/5/7 bleibt der entscheidende Satz zunächst ein *vorläufiges Ergebnis*. „Endergebnis bestätigen“ schließt das Match und gibt den Tisch frei; zuvor können einzelne Sätze geändert werden. Best-of-1 endet wie bisher sofort nach der Satzbestätigung.
