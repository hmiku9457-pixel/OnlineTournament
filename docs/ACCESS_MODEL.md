# Zugriffsmodell – aktueller Online-Testbetrieb

- Ohne Anmeldung sind Gerätedaten für alle Benutzer desselben Browserprofils zugänglich. Angemeldete Benutzer können solche Veranstaltungen einzeln und nach Bestätigung ins eigene Konto kopieren.
- Mit Anmeldung bestimmt das Konto den Arbeitsbereich. Neue Änderungen werden automatisch abgeglichen. Jede Veranstaltung hat eine erneuerbare Bearbeitungssperre von 90 Sekunden. Schreibzugriffe erfordern den passenden Eigentümer, die erwartete Revision und eine eindeutige Vorgangs-ID.
- Spieler: widerrufbarer persönlicher Link, nur eigene Spiele, Status, Aufrufe und Ergebnismeldungen. Keine direkte Änderung der offiziellen Wertung. Die Turnierleitung übernimmt Meldungen ausdrücklich.
- Zuschauer: widerrufbarer nicht gelisteter Link. Standardmäßig aggregierter Fortschritt; Namen, Spielstände, Tabellen und KO-Bäume nur nach separater Freigabe.
- Sicherungen und Wiederherstellungspunkte: ausschließlich Eigentümer; historische Stände werden nicht blind auf die aktive Online-Revision zurückgeschrieben. Lokale Wiederherstellung überschreibt kein bestehendes lokales Turnier.
- Der Datenbankzugriff läuft über eng begrenzte RPCs; private Tabellen sind nicht direkt für Browserrollen lesbar. Widerruf wird bei der nächsten erfolgreichen Prüfung sichtbar. Persönliche Links sind Zugangsschlüssel und dürfen nicht öffentlich geteilt werden.

Die [Sperre](ENTWICKLUNGSPAKET_1.md) gilt für die gesamte Veranstaltung. Die Offline-Fortsetzung einer Kontositzung erfordert eine Bestätigung. Sie umfasst zwischengespeicherte Daten und neue Vorgänge. Beim Wiederverbinden werden Konto, Revision und Sperre geprüft. Auf gemeinsam genutzten Rechnern ein geschütztes Browserprofil verwenden. Die lokale Datenhaltung bleibt nach der Abmeldung bestehen.

## Nicht freigegeben / nicht implementiert
Mehrere unabhängige Turnierleiterkonten, Organisationen, zugewiesene Schiedsrichter- oder Helferrollen, Hintergrund-Push, direkte Realtime-Freigabe privater Daten sowie automatische Zusammenführung konkurrierender Änderungen sind keine Fähigkeiten dieses Stands. Das alte Rollenmodell ist ein Architekturentwurf, nicht der produktive Zugriffspfad.
