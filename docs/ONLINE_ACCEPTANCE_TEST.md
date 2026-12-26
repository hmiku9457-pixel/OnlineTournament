# Manuelle Abnahme für Version 0.2.1

[Turnierseite öffnen](https://hmiku9457-pixel.github.io/OnlineTournament/) · [Build 1160](https://github.com/hmiku9457-pixel/OnlineTournament/actions/runs/51993982686) · [Betriebsanleitung](ENTWICKLUNGSPAKET_1.md)

Für die erste Rückmeldung reicht Abschnitt A. Die Anmeldung per Magic Link wurde bereits im vorigen Stand erfolgreich ausprobiert. Hier geht es um die tägliche Arbeit nach dem Anmelden. Nur fiktive Teilnehmer und eigens angelegte Testveranstaltungen verwenden. Vor einem Ausfalltest alle anderen Arbeiten abschließen und sichern. Niemals für einen Test Browserdaten löschen.

## A – Kurztest in 5 bis 10 Minuten

Ein Rechner, ein normales Browserprofil und ein Konto genügen. Alte Turnier-Tabs nach dem Speichern schließen, die Seite bei bestehender Internetverbindung neu öffnen und die Versionsanzeige links unten prüfen. Erwartet wird `v0.2.1 · Build 1160 · 29eb3e03`. Bei einem anderen Stand die angezeigte Version festhalten.

| ID | Aktion | Erwartung |
|---|---|---|
| A01 | Bestehende Anmeldung verwenden oder einmal anmelden. **Alle Turniere** und **Veranstaltungen** aufrufen. | Die Sitzung ist aktiv. Es gibt einen gemeinsamen Einstieg ohne zusätzliche Online-Liste. |
| A02 | Unter **Veranstaltungen** auf **+ Veranstaltung erstellen** klicken und „Probe Halle A“ mit zwei Tischen speichern. | Die Veranstaltung darf leer bleiben. Die Anwendung gleicht sie automatisch mit dem Konto ab. |
| A03 | In Halle A über **+ Turnier erstellen** den Wettbewerb „Freizeit“ einrichten. Tischtennis, Einzel, Jeder gegen jeden, ein Gewinnsatz (BO1), zwei Tische, Ada, Ben, Cem und Dana. | Keine Auswahl des Speicherorts. Der Wettbewerb erscheint einmal unter **Alle Turniere** und gehört zu Halle A. |
| A04 | Turnier starten, erste Phase freigeben, ein Spiel am ersten Tisch starten und 11 zu 7 eintragen. Paarung und Spielnummer notieren. | Ergebnis und Tabelle passen. Der Tisch ist wieder verfügbar. Der Status wechselt zu **Online** und **Synchronisiert**. |
| A05 | **Freigeben und zurück** wählen, Seite neu laden und „Freizeit“ über **Alle Turniere** öffnen. | Veranstaltung, Teilnehmer, Nummer, Ergebnis und Tabellenstand sind erhalten. Kein weiterer Import und keine doppelte Anlage. |

Bei einer Abweichung die Schritt-ID, die angezeigte Meldung und die letzte erfolgreiche Aktion festhalten. Bei Erfolg als Nächstes C01 und C02 mit einem zweiten Gerät durchführen. Die zweite Veranstaltung für C01 lässt sich vorher leer anlegen.

## B – Zentrale Leitung und Spielnummern

| ID | Aktion | Erwartung |
|---|---|---|
| B01 | In Halle A vor Beginn der zentralen Leitung einen zweiten Wettbewerb „Aktive“ mit vier weiteren Personen ergänzen. Vier Tische einrichten und beide Wettbewerbe starten. | Verbindliche Spiele haben innerhalb der Veranstaltung eindeutige Nummern. Die in A04 notierte Paarung behält ihre Nummer. |
| B02 | In der zentralen Leitung Spiele beider Wettbewerbe zuweisen, einen belegten Tisch erneut wählen, ein Spiel verlegen und eine Pause einlegen. | Keine Doppelbelegung. Hallenansicht, Einzelturnier und zentrale Leitung zeigen dieselben Zuweisungen. |
| B03 | Vor der Abschlusskontrolle das Ergebnis aus A04 auf 7 zu 11 korrigieren. Restliche Spiele abschließen und Tabelle prüfen. | Der Sieger wechselt, die Spielnummer bleibt. Die Abschlusskontrolle bezieht sich auf den korrigierten Stand. |
| B04 | Ein separat gestartetes Turnier mit verbindlichen Nummern einer leeren Testveranstaltung zuordnen. Danach ein weiteres gestartetes Einzelturnier hinzufügen und das erste herauslösen versuchen. | Die erste Zuordnung erhält die Nummern. Zwei aktive Nummernkreise lassen sich nicht vereinen. Ein aktives Mitglied bleibt zugeordnet. |
| B05 | Sechs Teilnehmer spielen drei Schweizer Runden. Vor und nach jeder Rundenfreigabe die Nummern vergleichen. Zusätzlich ein K.-o.-Feld mit einem Freilos prüfen. | Jede verbindliche Paarung wird genau einmal nummeriert. Vorschau, Freilos und offene Positionen verbrauchen keine Nummer. |
| B06 | Acht Personen in zwei Gruppen, vier Qualifikanten, anschließend K.-o. Eine Ergebniskorrektur vor und nach dem Start der Folgephase versuchen. | Vor dem Start die Qualifikation erneut prüfen. Nach dem Start ist die frühere Wertung gesperrt. |
| B07 | Einen Spieltagswechsel mit Pause planen und den Browser nach dem Abgleich neu öffnen. | Datum, Pause und Spielfortschritt bleiben konsistent. |

## C – Übergabe, Beamer und Freigaben

A ist der Leitungsrechner. B ist ein zweites Gerät oder ein eigenes Browserprofil mit demselben Konto. Für öffentliche Links ein weiteres, abgemeldetes Profil verwenden.

| ID | Aktion | Erwartung |
|---|---|---|
| C01 | In A „Freizeit“ öffnen und die Sperre halten. In B den zweiten Wettbewerb derselben Veranstaltung oder die Veranstaltungsleitung öffnen. Danach in B eine andere freie Testveranstaltung öffnen. | B kann Halle A nicht bearbeiten. Die Sperre gilt für alle Wettbewerbe dieser Halle. Die andere Veranstaltung bleibt unabhängig. |
| C02 | In A den Abgleich abwarten und **Freigeben und zurück** wählen. In B Halle A erneut öffnen, Spielnummer und Ergebnis vergleichen. Eine weitere Änderung speichern, synchronisieren und zurückgeben. | Beide Geräte zeigen denselben Stand. A sieht die Änderung nach dem Abgleich. |
| C03 | Zweiten Leitungstab im selben Profil öffnen. Daneben die lokale Live-Ansicht für den Beamer öffnen. | Ein einzelner Leitungstab darf schreiben. Die Live-Ansicht zeigt Änderungen, ohne die Leitung zu sperren. |
| C04 | Über **Freigaben und Verlauf** einen Zuschauerlink erzeugen. Ohne Anmeldung öffnen, Details freigeben und wieder entziehen. Danach den Link widerrufen. | Nur freigegebene Daten erscheinen. Nach der nächsten erfolgreichen Prüfung ist der alte Link gesperrt. |
| C05 | Optional persönliche Links mit Testpersonen prüfen. Aufruf bestätigen, erneut aufrufen, übereinstimmende und abweichende Ergebnisse melden. Links wechseln. | Nur eigene Spiele sind zugänglich. Ein neuer Aufruf erfordert erneute Bestätigung. Die Leitung entscheidet über Ergebnisvorschläge. Alte Links verlieren den Zugriff. |

## D – Netzausfall und Wiederverbindung

Für D01 bis D04 zwei neue Veranstaltungen „Probe Nord“ und „Probe Süd“ verwenden. Nord enthält ein laufendes Turnier und einen noch ungestarteten Wettbewerb „Reserve“. Beide Veranstaltungen zuvor laden. Die zentrale Leitung muss für die Verschiebung beendet sein. Erst beginnen, wenn **Synchronisiert** erscheint und **Offline-Neustart noch nicht bereit** verschwunden ist.

| ID | Aktion | Erwartung |
|---|---|---|
| D01 | Auf A die Verbindung unterbrechen und **Abgleichen** wählen. Den Wechsel zunächst ablehnen, dann **Offline weiterarbeiten** bestätigen. | Erst nach Bestätigung ist die Bearbeitung wieder möglich. **Offlinebetrieb** bleibt erkennbar. |
| D02 | Ein Ergebnis erfassen. Über **Turnier verschieben** die „Reserve“ von Nord nach Süd verschieben. **Alles sichern** wählen. | Beide Änderungen sind auf A sichtbar. Die Reserve ist genau einmal zugeordnet. Die lokale Beameransicht folgt den Ergebnissen. Öffentliche Links können zurückliegen. |
| D03 | Ohne Verbindung dieselbe Seite im gleichen Profil neu laden. Falls gefragt, Offlinebetrieb bestätigen. | Spielnummer, Ergebnis, Tischbelegung, Zuordnung und offene Änderungen sind erhalten. Die Sitzung nicht abmelden. |
| D04 | Netz wieder einschalten. **Abgleichen** wählen und auf **Synchronisiert** warten. Freigeben und in B beide Veranstaltungen prüfen. | Quelle und Ziel sind vollständig aktualisiert. Keine Dublette und kein verlorenes Ergebnis. |
| D05 | Für einen separaten Konflikttest auf A eine neue Probe synchronisieren, offline gehen und ändern. B nach Ablauf der Sperre von 90 Sekunden seit der letzten Verlängerung dieselbe Veranstaltung anders bearbeiten lassen. In B synchronisieren und freigeben, dann A wieder verbinden. | A meldet **Abgleich erforderlich**. Es erfolgt kein stilles Überschreiben. |
| D06 | In A zuerst **Alles sichern**. Nur für diese Testdaten **Serverstand übernehmen** bestätigen. Unter **Automatische Wiederherstellungspunkte** die lokale Fassung sichern und getrennt prüfen. | Der aktive Stand entspricht B. Die abweichende Fassung von A bleibt nachvollziehbar. |

Ein Abbruch direkt nach erfolgreichem Server-Schreibvorgang wird automatisiert geprüft. Dazu muss während der manuellen Probe keine Antwort gezielt abgefangen werden.

## E – Gerätedaten, Sicherungen und Kontotrennung

| ID | Aktion | Erwartung |
|---|---|---|
| E01 | Optional in einem neuen Browserprofil ohne Anmeldung einen Wettbewerb mit einem Ergebnis anlegen. Im selben Profil anmelden. **Ins Konto übernehmen** erst abbrechen, dann bestätigen. | Zunächst bleibt die Fassung auf dem Gerät. Nach Bestätigung entsteht genau eine Kontofassung mit denselben Spielnummern und Ergebnissen. |
| E02 | Im Konto das Ergebnis ändern, synchronisieren und abmelden. Danach wieder anmelden. | Ohne Anmeldung erscheint die ursprüngliche Fassung. Im Konto erscheint die geänderte Fassung. Die lokale Vorlage wird nicht erneut zur Übernahme angeboten. |
| E03 | Eine vollständige JSON-Sicherung in einem frischen, abgemeldeten Browserprofil **Identisch wiederherstellen**. Wiederholen und danach **Als unabhängige Kopie importieren** wählen. | Vorhandene IDs sind vor Überschreiben geschützt. Die Kopie hat eigene IDs und behält die sportlichen Daten. |
| E04 | Bei einer weiteren Probe mit demselben Konto und ohne offene Änderungen auf dem Zielgerät **Online-Veranstaltung fortsetzen** wählen. Das Ausgangsgerät währenddessen geschlossen lassen. | Nur eine zulässige Änderungskette wird fortgesetzt. Bei abweichendem Stand kein stilles Überschreiben. |
| E05 | In einer Dateikopie einen Teilnehmernamen ändern und die Prüfsumme unverändert lassen. Import versuchen. | Die Anwendung lehnt die Datei ab. Der bisherige Bestand bleibt erhalten. |
| E06 | Optional nach bestätigtem Abgleich das Konto im selben Browser wechseln. | Kontodaten, Entwürfe und Wiederherstellungspunkte des ersten Kontos bleiben getrennt. Ohne Anmeldung angelegte Gerätedaten können im Browserprofil sichtbar sein. |

## Generalprobe für den 16. Januar

Mit der späteren Hallentechnik zwei Wettbewerbe parallel spielen. Acht Personen in zwei Gruppen mit anschließender K.-o.-Phase und sechs Personen im Schweizer System mit drei Runden einplanen. Zwei Gewinnsätze (BO3), Losentscheid bei Gleichstand und kein Spiel um Platz drei. Satzpunkte auf Spielzetteln protokollieren. Aufrufe über das Mikrofon, Beameranzeige, Tischwechsel und eine Unterbrechung der Verbindung prüfen. Zum Schluss die gespeicherten Ergebnisse mit den Zetteln vergleichen und die Sicherung auf einem zweiten Rechner öffnen.

**Freigabekriterien** sind vollständige Ergebnisse nach Neustart und Gerätewechsel, stabile Spielnummern, eindeutige Zuordnungen, wirksame Sperren, funktionierende Wiederherstellung und erkennbare Konflikte. Bei Datenverlust, Fremdzugriff, Doppelbelegung oder stiller Überschreibung den Test stoppen und beide Stände sichern. Für die Hallenfreigabe ist die praktische Probe noch offen.

| Schritt | Build, Gerät und Browser | Beobachtung und Status | Wiederholbar | Bestanden |
|---|---|---|---|---|
| A01 |  |  |  |  |

Keine Anmeldelinks, persönlichen Zugangsschlüssel oder Sicherungen mit echten Daten in Fehlerberichte aufnehmen.

## Automatisierte Belastungsprobe
Die CI simuliert 32 Teilnehmer in acht Gruppen und einer anschließenden KO-Runde sowie 16 Teilnehmer im Jeder-gegen-jeden-Modus. Die separate Leseprobe verwendet acht parallele PostgreSQL-Verbindungen, 32 persönliche Zugangsschlüssel und 704 vollständige bzw. bedingte Bundle-Abfragen. Sie kontrolliert auch, dass fremde Paarungen nicht sichtbar sind und widerrufene Links keine Daten mehr liefern. Die Laufzeit wird im CI-Protokoll ausgegeben, ist aber keine Aussage über die reale Supabase-HTTP-Kapazität, Mobilfunk oder die maximale Zuschauerzahl.

## Grenzen der Serverprüfungen
- Gruppen- und Jeder-gegen-jeden-Paarungen werden anhand des eingefrorenen Teilnehmerfelds und des Rotationsverfahrens auf dem Server geprüft. Vollständige serverseitige Qualifikations- und Sonderentscheidungsberechnung bleibt offen.
- Die Spieler-Änderungsgrenze beträgt 30 erfolgreiche neue Zustandsänderungen je Teilnehmer und Kalenderminute. Sie schützt weder vor volumetrischen HTTP-Angriffen noch vor allen ungültigen Anfragen. Eine Gateway-Drosselung erfordert gesonderte Infrastruktur.

Die Mehrphasen-Simulation wird zusätzlich mit 64 Teilnehmern (16 Gruppen, 32 KO-Qualifikanten, 16 Tischen) ausgeführt. Eine Gruppen-/Ligaphase kann serverseitig erst freigegeben werden, wenn die Zahl tatsächlich beendeter gültiger Paarungen vollständig ist. Die sportliche Auswahl der Qualifikanten selbst bleibt ein separater Prüfbereich.
