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

Die Ports 4173 bis 4175 müssen frei sein. Für gezielte Prüfungen stehen `npm run test:storage` und `npm run test:db` bereit. Nach einem SQL-Testlauf eine frische Testinstanz verwenden. Die historischen RPC-Tests laufen vor der Ablösung des alten Schreibpfads. Die aktuellen Prüfungen spielen anschließend das echte IndexedDB-Journal über die neue Schnittstelle ein.

## GitHub Actions

1. Entwicklungsbranches und Pull Requests rufen `validate.yml` über `ci.yml` auf. Auf `main` verwendet `deploy-pages.yml` dieselbe Prüfung. Reine Änderungen an README und Dokumentation lösen keine neue Veröffentlichung aus.
2. Die Pflichtprüfungen umfassen feste Toolversionen, `npm ci`, unverändertes Lockfile, Lint, Typprüfung, Tests, Migrationen in einer isolierten Datenbank, SQL- und Lastprüfungen, Build und Browserläufe. Der Produktionsaudit ist beratend.
3. Der geprüfte Build wird als Pages-Artefakt für 30 Tage hinterlegt. Vor der Freigabe müssen die Datenbank erreichbar, `get_workspace_schema_version()` gleich 2 und der Commit noch der aktuelle Stand auf `main` sein. GitHub Actions führt keine Migrationen an Supabase aus.
4. Nach dem Deployment prüft der Workflow Commit, HTML, Service-Worker-Digest und Erreichbarkeit aller Dateien im Release-Manifest. Erst danach wird die Dokumentation des Releases angepasst.

Schemaänderungen vorab isoliert testen, den betroffenen Datenbestand sichern und die Wiederherstellbarkeit prüfen. Angewendete Migrationsversionen mit dem Repository abgleichen. Für einen Rückbau die letzte kompatible Anwendungsversion als neuen Commit durch dieselben Prüfungen führen. Bei inkompatiblem Schema zuerst eine geprüfte Korrekturmigration planen. Keine aktiven Daten auf ältere Revisionen zurücksetzen.

Dependabot prüft npm und GitHub Actions am ersten Tag jedes Monats um 08:00 Uhr in Europe/Berlin. Updates durchlaufen die reguläre Prüfung.
