# Notfallbetrieb und externe Sicherungen

## Während eines Turniers

Bei einem Ausfall von Supabase auf dem vorbereiteten Leitungsrechner **Offline weiterarbeiten** bestätigen. Das Gerät als einzige Leitung weiterverwenden und über **Alles sichern** eine vertrauliche JSON-Datei außerhalb des Browserprofils ablegen. Bei einer belegten Sperre im Lesemodus bleiben, bis die bisherige Leitung freigibt. Ohne funktionsfähigen lokalen Speicher auf Spielzettel ausweichen.

Sobald das Netz zurückkehrt, ausstehende Vorgänge und Bestätigungen kontrollieren. Bei Konflikten die angezeigten Veranstaltungsnamen prüfen und vor der Serverübernahme die lokale Fassung exportieren. Eine Verschiebung verbindet Quelle und Ziel. Unabhängige Veranstaltungen können bereits abgeglichen sein. Details stehen im [Betriebsablauf für EP1](ENTWICKLUNGSPAKET_1.md).

## Optional: verschlüsselter täglicher Anwendungsdaten-Export
Der Workflow `encrypted-backup.yml` ist standardmäßig deaktiviert. Aktivierung erfordert explizit:
1. Lokal ein age-Schlüsselpaar erstellen (age-keygen). Privaten Schlüssel offline und separat sichern; niemals in GitHub hinterlegen.
2. In GitHub Actions Secrets `BACKUP_AGE_RECIPIENT` (öffentlicher age-Schlüssel) und `SUPABASE_BACKUP_DB_URL` (Session-Pooler oder direkte TLS-Verbindung mit geeigneter DB-Leserolle) einrichten. Kein Service-Role-Key, keine Zugangsdaten ins Repository.
3. Repository-Variable `ENABLE_ENCRYPTED_BACKUPS=true` setzen und Workflow manuell auslösen. Nur verschlüsselte Artefakte werden für 14 Tage gespeichert, nicht im Git-Verlauf.
4. Artefakt herunterladen, SHA256 prüfen und mit dem privaten Schlüssel in einer kontrollierten Umgebung entschlüsseln. Dump-Inhaltsverzeichnis mit pg_restore --list prüfen. Auf isolierter Testdatenbank Wiederherstellung testen. Niemals ungeprüft in die aktive Datenbank importieren.

Der Export umfasst Anwendungstabellen, inklusive privater Teilnehmerdaten und Zugangslinks. Auth-Nutzer, Auth-Konfiguration, Rollen, Funktionen und Infrastruktur werden nicht gesichert. Für eine vollständige Projektwiederherstellung sind passende Auth-Identitäten und aktive Migrationen sowie eine gesonderte Supabase-Projektsicherung erforderlich. Zugangslinks nach einer Wiederherstellung widerrufen/rotieren; alte Leases und Budgets vor Wiederaufnahme bereinigen. Wiederherstellung ist kein automatisches Zurückrollen laufender Turniere.

## Grenzen
Keine Backup-Secrets oder private Entschlüsselungsschlüssel werden von der Anwendung verwaltet. Solange die Variable nicht gesetzt und ein erfolgreicher Export samt Wiederherstellungsprobe nicht bestätigt ist, besteht kein bestätigtes externes Backup. GitHub-Aufbewahrung und Supabase-Tarifbedingungen beachten. Siehe https://supabase.com/docs/guides/platform/backups und https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore.

## Spielzettel und Ergebnisrücklauf (EP4)

1. Vor dem Start **Spielzettel drucken**. Vier oder acht Zettel, BO3/5/7 und Schnittlinien wählen. Pro A4-Blatt entsteht eine Druckvorlage. Exemplare im Browser einstellen. Bei 100 % ohne Kopf- und Fußzeilen testweise drucken, schneiden und mit echten Satzpunkten ausfüllen.
2. Die Turnierleitung trägt Spielnummer, Tisch und beide Seiten in der angezeigten Reihenfolge ein und ruft sie am Mikrofon auf. Bei einer Verlegung die Tischnummer berichtigen. Die Spielnummer bleibt bestehen.
3. Im Hallenplan auf die Partie klicken. Bei mehreren Rückgaben alternativ **Spielnummer** eingeben und Enter drücken. Zettel gegen Wettbewerb, Phase, Runde und A/B prüfen. Zeileneingabe aus Sicht von A, etwa `7 -8 10` für 11:7, 8:11 und 12:10. Vorschau mit Papier vergleichen und erneut bestätigen. Die Abschlusskontrolle folgt separat.
4. Erst nach lokal bestätigtem Abschluss den Tisch wieder nutzen. Erledigte Zettel nach Nummer ablegen. Bei unklarer oder fehlgeschlagener lokaler Speicherung Zettel getrennt behalten, den gespeicherten Stand prüfen und den Tisch bis zur Klärung freihalten. Bei vorübergehendem Ausfall des Servers trotz erfolgreicher lokaler Speicherung die Übertragung erneut versuchen oder bewusst offline weiterarbeiten. Auf einem Gerät bleiben und später den Abgleich kontrollieren.
5. Regelmäßig eine externe V2-Sicherung erstellen, besonders nach neuen Paarungen und Rundenfreigaben. Nach Geräteausfall alte Leitung stilllegen. Neueste zuverlässige Quelle und die vorgesehene Geräteübernahme nutzen. Belegung vor dem nächsten Aufruf prüfen.
6. Fehlende Ergebnisse in zeitlicher Reihenfolge nachtragen. Ohne Tischzuweisung nur für nachweislich gespielte Partien **Paarung geprüft – Ergebnis nachtragen** wählen. Bereits übereinstimmende Ergebnisse abhaken. Bei Abweichung nur die zulässige Korrektur verwenden und die Abschlusskontrolle wiederholen.
7. Bei fehlenden, stornierten oder widersprüchlichen Nummern anhalten. Auf dem Zettel steht kein Wettbewerb. Dieselben Personen können mehrfach gegeneinander spielen. Zuerst neueren Serverstand, Sicherungsdatei oder Wiederherstellungspunkt prüfen. Bei verlorenen Nummernregistern ist die ursprüngliche Zuordnung nicht garantiert. Voraussetzungen und Freigaben nur anhand sicherer Unterlagen rekonstruieren. Widersprüchliche Stände separat sichern und keine Zuordnung erzwingen.
