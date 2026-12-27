# Entwicklung und Freigabe

## Lokaler Start

Node 22.24.0 und npm 10.9.4 verwenden. Nach einem Versionswechsel die Vorgaben in `.nvmrc`, `.npmrc`, `package.json`, Lockfile und Workflow gemeinsam prüfen.

```bash
node --version
npm --version
npm ci
npm run dev
```

Der lokale Modus verwendet IndexedDB. Für Online-Entwicklung ausschließlich ein Testprojekt über `.env.local` konfigurieren. Der Pages-Build verwendet die öffentliche Konfiguration aus `supabase-public.json`. Keine privilegierten Schlüssel in Browsercode oder Build-Variablen aufnehmen.

## Freigabe lokal nachvollziehen

Eine frische, wegwerfbare PostgreSQL-17-Datenbank namens `tournament_ci` auf der Loopback-Adresse und das Programm `psql` bereitstellen. Die SQL-Tests erzeugen Rollen, synthetische Authentifizierung und Testdaten. Dafür keine vorhandene Anwendungsdatenbank benutzen.

```bash
export DATABASE_URL=postgresql://postgres:ci-only@127.0.0.1:5432/tournament_ci
node_modules/.bin/playwright install --with-deps chromium
npm run test:all
```

Die Ports 4173 bis 4176 müssen frei sein. Für gezielte Prüfungen stehen `npm run test:storage` und `npm run test:db` bereit. Nach einem SQL-Testlauf eine frische Testinstanz verwenden. Die historischen RPC-Tests laufen vor der Ablösung des alten Schreibpfads. Die aktuellen Prüfungen spielen anschließend das echte IndexedDB-Journal über die neue Schnittstelle ein.

## GitHub Actions

1. Entwicklungsbranches und Pull Requests rufen `validate.yml` über `ci.yml` auf. Auf `main` verwendet `deploy-pages.yml` dieselbe Prüfung. Reine Änderungen an README und Dokumentation lösen keine neue Veröffentlichung aus.
2. Die Pflichtprüfungen umfassen feste Toolversionen, `npm ci`, unverändertes Lockfile, Lint, Typprüfung, Tests, Migrationen in einer isolierten Datenbank, SQL- und Lastprüfungen, Build und Browserläufe. Der Produktionsaudit ist beratend.
3. Der geprüfte Build wird als Pages-Artefakt für 30 Tage hinterlegt. Vor der Freigabe müssen die Datenbank erreichbar, `get_workspace_schema_version()` gleich 2 und der Commit noch der aktuelle Stand auf `main` sein. Die Produktionsprüfung ruft ausschließlich die beiden Lesefunktionen für Erreichbarkeit und Schema auf. Migrationen laufen nur in den wegwerfbaren Testumgebungen.
4. Nach dem Deployment prüft der Workflow Commit, HTML, Service-Worker-Digest und Erreichbarkeit aller Dateien im Release-Manifest. Erst danach wird die Dokumentation des Releases angepasst.

Schemaänderungen vorab isoliert testen, den betroffenen Datenbestand sichern und die Wiederherstellbarkeit prüfen. Angewendete Migrationsversionen mit dem Repository abgleichen. Für einen Rückbau die letzte kompatible Anwendungsversion als neuen Commit durch dieselben Prüfungen führen. Bei inkompatiblem Schema zuerst eine geprüfte Korrekturmigration planen. Keine aktiven Daten auf ältere Revisionen zurücksetzen.

Dependabot prüft npm und GitHub Actions am ersten Tag jedes Monats um 08:00 Uhr in Europe/Berlin. Die ESLint-Pakete bilden eine gemeinsame Update-Gruppe. Vite, das React-Plugin und Vitest bilden die zweite Gruppe. Alle Updates durchlaufen die reguläre Prüfung.

## Prüfstand für 0.2.4

Die Migration `20261227140652_ep2_event_control.sql` erweitert den V2-Vertrag. `supabase/tests/ep2_hall.sql` prüft die Hallenbelegung mit künstlichen Einzel- und Doppelmeldungen. `supabase/tests/event_workspaces.sql` prüft unter anderem die Zurückweisung einer falschen Übergaberevision und den vollständigen Rollback bei einer ungültigen Teiländerung.

`scripts/ep2-browser.mjs` läuft aus `test:offline` mit eigener Vite-Instanz auf Port 4176. Zwei Chromium-Profile verwenden ein synthetisches Konto. Der Test leitet die RPC-Aufrufe zur isolierten PostgreSQL-Datenbank um. Sechs Wettbewerbe, mehrere Spielsysteme, Satzstände, Übergabe, Notfallimport und Wiederaufnahme werden gemeinsam geprüft. Bei der letzten Freigabe verwirft der Test gezielt die Antwort nach dem Datenbankzugriff. Die getrennte Prüfung des Produktionsbuilds und der Offline-Neustart bleiben erhalten. Siehe [Prüfprotokoll](ENTWICKLUNGSPAKET_2.md).

Der Build verwendet Vite 8, Vitest 5 und ESLint 10. Das Lockfile legt die Installation fest. Bestehende Ausnahmen für `react-hooks/set-state-in-effect` sind dateiweise in `eslint-suppressions.json` erfasst. Beim Abbau der Ausnahmen den Eintrag mitprüfen. Die Regel bleibt für neuen Code aktiv.

Zusätzlich zum PostgreSQL-Test startet `scripts/test-supabase-ci.sh` auf dem Actions-Runner eine separate Supabase-Instanz mit den Repository-Migrationen, lokaler Anmeldung und PostgREST. Die CLI ist über Version und SHA-256 festgelegt. Zwei synthetische Konten testen Leserechte, Wiederholungen, atomare Ablehnung, Sperrkonflikte, veraltete Freigaben und die Übergabe. Nach Abschluss wird die Instanz verworfen. Ein lokaler Lauf über `test:all` enthält den PostgreSQL-Test, die zusätzliche Supabase-Instanz startet im GitHub-Lauf.

`scripts/ep17-browser.mjs` prüft zwei Beamerfenster, Eingabefokus, Satzvalidierung, direkte Korrektur, zweistufige Schnelleingabe, gespeicherte Einzelhaken, Sammelbestätigung in beiden Leitungsansichten, Ablehnung eines zwischenzeitlich geänderten Ergebnisstands, Abbruch, Offlinebetrieb und die erneute Anzeige nach Turnierabschluss. Die Sammelbestätigung validiert den gesamten Prüfstand vor jeder Mutation und bündelt Prüfhaken, Audit und Fortschritt über eine synchrone Speichertransaktion. `scripts/offline-browser-smoke.mjs` verbindet den Produktionsbuild über simulierte Sitzungen mit der echten SQL-Funktion in der Testdatenbank. Die Prüfung umfasst den Ausfall über einem offenen Dialog und den gleichzeitigen Abgleich zweier unterschiedlich betroffener Veranstaltungen.

Der Browserlauf mit `VITE_LEGACY_SMOKE=1` prüft historische Funktionen in einem isolierten Entwicklungsserver. Im Produktionsbuild bestimmt die Sitzung den Arbeitsbereich. Die regulären Browserläufe prüfen die gemeinsame Oberfläche. Für die manuelle Abnahme gilt der [Testplan](ONLINE_ACCEPTANCE_TEST.md).
