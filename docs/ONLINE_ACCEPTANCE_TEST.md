# Kurztest für EP2 · Version 0.2.4

[Turnierseite öffnen](https://hmiku9457-pixel.github.io/OnlineTournament/) · [Build 1163](https://github.com/hmiku9457-pixel/OnlineTournament/actions/runs/52120960296) · [Betriebsanleitung und Prüfprotokoll](ENTWICKLUNGSPAKET_2.md)

**Manuelle EP2-Abnahme bestanden.** Die Turnierleitung hat alle Nachtests als erfolgreich gemeldet. Den erfolgreichen Nachtest von EP1.8 nur bei Abweichungen wiederholen. Die automatische Prüfung läuft mit synthetischen Daten. Der Einsatz in der Halle braucht eine separate Probe.

EP2 wurde mit Build 1163 manuell abgenommen. [Build 1164](https://github.com/hmiku9457-pixel/OnlineTournament/actions/runs/52124220844) enthält ausschließlich Änderungen der Testinfrastruktur und Dokumentation; die vollständigen technischen Prüfungen wurden wiederholt.

## Vorbereitung

Änderungen sichern. Alle Turnier-Tabs schließen und online neu öffnen. Links unten auf beiden Geräten `v0.2.4 · Build 1163 · 90534306` kontrollieren. Dasselbe Testkonto in zwei getrennten Browserprofilen A und B verwenden. Vorher auf beiden einen Offline-Neustart testen. Das Zuschauerfenster im Profil der aktiven Leitung öffnen. Eine separate Veranstaltung mit fiktiven Daten anlegen. Niemals für diese Probe die Browserdaten löschen.

Für den kurzen Durchgang reichen ein Einzel und ein Doppel mit einem gemeinsamen Spieler, BO3 und fünf Hallentischen. Für die Vollprobe zusätzlich vier Wettbewerbe und einen sechsten Tisch anlegen. Am Ende jeder Zeile Iststand, Gerät und gegebenenfalls betroffene Spielnummer notieren.

| Schritt | Auf dem Leitungsrechner ausführen | Erwartung | Status |
|---|---|---|---|
| 1 · Teilnehmer | Gleichnamige Einzel- und Doppelmeldung zunächst als unterschiedlich bestätigen. Vor Turnierstart über den Stamm zusammenführen. Leitung neu öffnen und ein Spiel der Person zuweisen. Zweites Spiel der Person über die andere Leitungsansicht anfordern. | Zweite Belegung blockiert. Eine falsche Zuordnung lässt sich für genau eine Doppelposition lösen. Bei zwei kollidierenden Spielen werden beide Tische genannt. | Bestanden |
| 2 · Tisch | Mit zwei internen Plätzen auf Hallentisch 4 beginnen, Satz speichern, nach 5 verlegen. Einzelansicht, Tischfilter und Beamer prüfen. | Überall Tisch 5, unveränderte Spielnummer, Satz und Startzeit. Nach der Endbestätigung ist der Tisch frei. | Bestanden |
| 3 · Wechsel mit Netz | B wartet auf der Sperrmeldung. A bestätigt ein Ergebnis und wählt sofort **Bearbeitung freigeben**. Auf B **Bearbeitung übernehmen** wählen. | A wechselt erst nach Bestätigung zur Übersicht. B erhält das Ergebnis genau einmal. Auch ein zweiter Klick löst keine weitere Übergabe aus. | Bestanden |
| 4 · Wechsel ohne Netz | A und B vom Netz trennen. B wählt **Offline weiterarbeiten**, erfasst einen weiteren Satz, sichert die Veranstaltung extern und stellt die Arbeit ein. Auf A im Offlinebetrieb unter **Turniersicherungen** den **Notfallwechsel im Offlinebetrieb** auswählen. Datei laden und neu starten. | Satz, Tische, Spielnummern und Prüfhaken stimmen. Nach Netzrückkehr nur A verwenden. Falls B noch gesperrt hat, Ablauf abwarten und ausdrücklich übernehmen. Keine doppelte Buchung. | Bestanden |

## Zusätzliche Geräteprobe

- Bei unveränderter Verbindung auf A die Sperre verlängern lassen. Auf B eine Aktualisierung des Countdowns abwarten. A ausschalten und den Ablauf beobachten. B darf auch nach null erst durch ausdrückliche Übernahme schreiben.
- Mit sechs laufenden Spielen und dokumentierten Satzständen den Notfallwechsel wiederholen. Die vorherige Sicherung behalten. Eine beschädigte Kopie und einen Import im fremden Testkonto getrennt prüfen. Keine Originaldatei verändern.
- Alle Wettbewerbe abschließen. Externen Export, eindeutige Spielnummern, Freigaben und freie Tische prüfen. Beim Beamerwechsel den Bildschirm aus dem aktiven Profil neu öffnen.

## Frühere Prüfungen

## Nachtest EP 1.8 (F15 / F18)

Der manuelle Nachtest bezieht sich auf eigens angelegte Testturniere. Die bisherige technische Endabnahme bleibt als Regressionstest erhalten. Für EP 1.8 genügt zunächst ein BO3-Schweizer-Testturnier mit vier Personen in einer Veranstaltung und ein Einzelturnier.

| ID | Aktion | Erwartet |
|---|---|---|
| F15-1 | In der Veranstaltung ein Spiel öffnen, unvollständige Zeile eingeben, dann `7 -5 10` und Enter. | Ungültige Zeile abgelehnt. Vorschau 2:1 mit 11:7, 5:11, 12:10. Tisch belegt, noch kein Endergebnis. |
| F15-2 | Vorschau korrigieren, neue gültige Zeile eingeben, bestätigen. Dasselbe im Einzelturnier testen; alternativ durch Schließen abbrechen. | Nur die explizite Endergebnisbestätigung speichert. Danach Tisch frei, bei Abbruch unveränderter Stand. |
| F15-3 | Ein bereits abgeschlossenes Spiel in der Abschlusskontrolle korrigieren; zunächst Vorschau abbrechen, dann bestätigen. | Bisheriges Ergebnis bis zur Bestätigung erhalten. Nummer bleibt gleich, Prüfhaken wird bei der Änderung zurückgesetzt. |
| F18-1 | Eine Begegnung einzeln bestätigen, **Alle Ergebnisse bestätigen** wählen, abbrechen und neu öffnen. | Dialog nennt Anzahl und Folge; keine Änderung nach Abbrechen, vorheriger einzelner Haken bleibt erhalten. |
| F18-2 | Sammelbestätigung im Einzelturnier abschließen, nächste Runde in der Veranstaltungsleitung ebenfalls prüfen und dort sammeln. | Jeder offene Haken wird gespeichert, nächste Runde entsteht einmal; bei letzter Phase korrekter Turnierabschluss. |
| F18-3 | Offlinebetrieb bestätigen, Eingabe- und Sammelbestätigung wiederholen; neu verbinden. | Lokal verbindlich erst nach den Bestätigungen, danach unveränderter Abgleich. Bei Stichentscheid keine Umgehung. |

Nicht Bestandteil von EP 1.8: F16 (Design Onlineanzeige), F17 (Platzbedarf Schnelleingabe), F19 (detaillierte Konfliktunterschiede), F20 (Hinweis zu belegten Tischen). Diese Punkte bleiben im Backlog.

## Endabnahme EP 1.7

A ist der Leitungsrechner. B verwendet dasselbe Testkonto in einem anderen Browserprofil oder auf einem anderen Gerät. Den Beamer als weiteres Fenster im Profil von A öffnen. Für die Ergebnisprüfungen ein eigenes Schweizer Testturnier mit vier Personen, drei Runden, zwei Tischen und BO3 einrichten. Für den Konflikttest zwei getrennte Veranstaltungen anlegen.

Für einen ersten Rundgang die Punkte **02 → 04 → 05 → 06 → 07** durchspielen. Danach Übergabe und Netzausfall getrennt prüfen. Die Spalte „Status“ bleibt bis zur manuellen Probe offen.

| Nr. | Paket | Aktion | Bestanden, wenn | Status |
|---|---|---|---|---|
| 01 | 1.7.5 | Bei offenem Ergebnisdialog Netz trennen. **Offline weiterarbeiten** zuerst abbrechen und dann mit **Lokal fortfahren** bestätigen. | Online steht der Status in der Seitenleiste. Der Anwendungsdialog ist erreichbar. Erst die Zustimmung erlaubt lokale Änderungen. | Offen |
| 02 | 1.7.2 | Während zweier laufender Spiele **+ Freier Tisch** wählen. Über **Veranstaltung bearbeiten** ein ungestartetes Turnier hinzufügen. Zusätzlich **+ Turnier erstellen** prüfen. | Die Leitung bleibt aktiv. Belegung, Nummern und Ergebnisse der laufenden Spiele bleiben gleich. | Offen |
| 03 | 1.7.2 | Bei freien Tischen zwei Namenspaare einmal als gleich und einmal als verschieden bestätigen. Leitung beenden, neu laden und aktivieren. | Für unveränderte Personen kommt keine erneute Frage. Dieselbe Person spielt nicht zugleich an zwei Tischen. | Offen |
| 04 | 1.7.4 | Im Hallenplan die Warteschlange filtern, ein Spiel einem freien Tisch zuweisen, den belegten Tisch öffnen und ein Ergebnis erfassen. | Paarung, Wettbewerb und Spielnummer stimmen. Der Tisch wird frei. Eine Doppelbelegung ist ausgeschlossen. | Offen |
| 05 | 1.7.3 | Ergebnisdialog öffnen, direkt `7 -5` und Enter eingeben. Danach `7 -5 10` und Enter; die Vorschau anschließend ausdrücklich bestätigen. | Eingabe hat Fokus. Die unvollständige Zeile wird abgelehnt. Die zweite zeigt 2 zu 1 mit 12 zu 10 im dritten Satz. Erst die Endergebnisbestätigung speichert und gibt den Tisch frei. | Offen |
| 06 | 1.7.3 | Nach Runde 1 zentral die Abschlusskontrolle öffnen, ein Ergebnis korrigieren, zurückkehren und ins Einzelturnier wechseln. | Spielnummer bleibt gleich. Beide Ansichten zeigen dieselben korrigierten Sätze und offenen Prüfhaken. | Offen |
| 07 | 1.7.3 | Nur eine Begegnung bestätigen, schließen und neu öffnen. Die bestätigte Partie über die Spieleliste korrigieren. Erst dann alle offenen Begegnungen prüfen. | Die Änderung hebt die Einzelbestätigung auf. Keine nächste Runde vor dem letzten Haken. Danach entsteht genau eine neue Runde. | Offen |
| 08 | 1.7.5 | Separates bereits nummeriertes Turnier „Gastpokal“ der aktiven Veranstaltung hinzufügen. Ein aktives Mitglied zu entfernen versuchen. | Die Meldung nennt das betroffene Turnier. Zuordnungen und Nummern bleiben unverändert. | Offen |
| 09 | 1.7.5 | Mit belegtem Tisch **Leitung beenden** prüfen, anschließend alle Spiele beenden oder Zuweisungen aufheben. | Die Anzahl offener Zuweisungen erklärt die Sperre. Erst danach ist das Beenden möglich. | Offen |
| 10 | 1.7.1 | Nach einer Offline-Verschiebung Quelle und Ziel gemeinsam sichern, in einem separaten Testprofil wiederherstellen und zusätzlich eine beschädigte Dateikopie prüfen. | Beide Stände sind vollständig. Ein fehlerhafter Import ändert keinen Bestand. Die gültig gehashte Datei mit fehlender Ausgangsveranstaltung wird automatisiert geprüft. | Offen |
| 11 | 1.7.1 | Zwei offline neu angelegte Veranstaltungen vor dem ersten Abgleich sichern. A schließen. Auf B im selben Konto die Sicherung online fortsetzen, synchronisieren und dieselbe Datei erneut fortsetzen. | Keine Dubletten, kein falscher Konflikt und keine erneute Anwendung der bestätigten Änderungen. | Offen |
| 12 | 1.7.1 | Auf A „Nord“ und „Süd“ offline ändern. Nach Ablauf der Sperre auf B nur „Süd“ anders ändern, abgleichen und freigeben. A verbinden. D05 und D06 beachten. | „Nord“ kommt auf B an. Für „Süd“ bleiben beide Fassungen verfügbar. Offline fortfahren, sichern und dann nur für „Süd“ den Serverstand übernehmen. „Nord“ bleibt erhalten. | Offen |
| 13 | 1.7.4 | Lokale Zuschauerfenster für Einzelturnier und Veranstaltung öffnen, Netz trennen und ein Ergebnis erfassen. Beide Fenster auch offline neu laden. | Beide Fenster im selben Profil folgen dem Spielstand. Öffentliche Links und andere Geräte benötigen Netz. | Offen |
| 14 | 1.7.5 | Während A bearbeitet, auf B **Turnier ansehen** wählen, Reiter wechseln und Speichern versuchen. A ändert ein Ergebnis, gleicht ab und wählt **Bearbeitung freigeben**. Auf B **Bearbeitung übernehmen** wählen. | B kann lesen, sieht aktualisierte Daten und darf erst nach Übernahme schreiben. Kein Verlassen der Ansicht nötig. | Offen |

**1.7.6 · Abschluss** · Für jeden Schritt Ergebnis und gegebenenfalls Uhrzeit, Gerätenamen, Browser und genaue Abweichung protokollieren. Die folgenden Abschnitte ergänzen die 14 Punkte um die bisherigen Regressionen. Bei einem Fehler in der Datenhaltung beide Fassungen sichern und die Freigabe aussetzen. Die Abnahme erfordert zusätzlich die Generalprobe mit der späteren Hallentechnik.

## A – Kurztest in 5 bis 10 Minuten

Ein Rechner, ein normales Browserprofil und ein Konto genügen. Alte Turnier-Tabs nach dem Speichern schließen, die Seite bei bestehender Internetverbindung neu öffnen und die Versionsanzeige links unten prüfen. Für den aktuellen Stand gilt die Versionsangabe am Seitenanfang. Bei einem anderen Stand die angezeigte Version festhalten.

| ID | Aktion | Erwartung |
|---|---|---|
| A01 | Bestehende Anmeldung verwenden oder einmal anmelden. **Alle Turniere** und **Veranstaltungen** aufrufen. | Die Sitzung ist aktiv. Es gibt einen gemeinsamen Einstieg ohne zusätzliche Online-Liste. |
| A02 | Unter **Veranstaltungen** auf **+ Veranstaltung erstellen** klicken und „Probe Halle A“ mit zwei Tischen speichern. | Die Veranstaltung darf leer bleiben. Die Anwendung gleicht sie automatisch mit dem Konto ab. |
| A03 | In Halle A über **+ Turnier erstellen** den Wettbewerb „Freizeit“ einrichten. Tischtennis, Einzel, Jeder gegen jeden, ein Gewinnsatz (BO1), zwei Tische, Ada, Ben, Cem und Dana. | Keine Auswahl des Speicherorts. Der Wettbewerb erscheint einmal unter **Alle Turniere** und gehört zu Halle A. |
| A04 | Turnier starten, erste Phase freigeben, ein Spiel am ersten Tisch starten und 11 zu 7 eintragen und bei Schnelleingabe anschließend ausdrücklich bestätigen. Paarung und Spielnummer notieren. | Ergebnis und Tabelle passen. Der Tisch ist wieder verfügbar. Der Status wechselt zu **Online** und **Synchronisiert**. |
| A05 | **Bearbeitung freigeben** wählen, Seite neu laden und „Freizeit“ über **Alle Turniere** öffnen. | Veranstaltung, Teilnehmer, Nummer, Ergebnis und Tabellenstand sind erhalten. Kein weiterer Import und keine doppelte Anlage. |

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
| C01 | In A „Freizeit“ öffnen und die Sperre halten. In B zuerst eine andere freie Testveranstaltung öffnen und freigeben. Dann den zweiten Wettbewerb von Halle A öffnen und im Lesemodus bleiben. | B kann Halle A nicht bearbeiten. Die Sperre gilt für alle Wettbewerbe dieser Halle. Die andere Veranstaltung bleibt unabhängig. |
| C02 | In A den Abgleich abwarten und **Bearbeitung freigeben** wählen. In B im Lesemodus **Bearbeitung übernehmen** wählen, Spielnummer und Ergebnis vergleichen. Eine weitere Änderung speichern, synchronisieren und zurückgeben. | Beide Geräte zeigen denselben Stand. A sieht die Änderung nach dem Abgleich. |
| C03 | Zweiten Leitungstab im selben Profil öffnen. Daneben die lokale Live-Ansicht für den Beamer öffnen. | Ein einzelner Leitungstab darf schreiben. Die Live-Ansicht zeigt Änderungen, ohne die Leitung zu sperren. |
| C04 | Über **Freigaben und Verlauf** einen Zuschauerlink erzeugen. Ohne Anmeldung öffnen, Details freigeben und wieder entziehen. Danach den Link widerrufen. | Nur freigegebene Daten erscheinen. Nach der nächsten erfolgreichen Prüfung ist der alte Link gesperrt. |
| C05 | Optional persönliche Links mit Testpersonen prüfen. Aufruf bestätigen, erneut aufrufen, übereinstimmende und abweichende Ergebnisse melden. Links wechseln. | Nur eigene Spiele sind zugänglich. Ein neuer Aufruf erfordert erneute Bestätigung. Die Leitung entscheidet über Ergebnisvorschläge. Alte Links verlieren den Zugriff. |

## D – Netzausfall und Wiederverbindung

Für D01 bis D04 zwei neue Veranstaltungen „Probe Nord“ und „Probe Süd“ verwenden. Nord enthält ein laufendes Turnier und einen noch ungestarteten Wettbewerb „Reserve“. Beide Veranstaltungen zuvor laden. Für die Verschiebung kann die zentrale Leitung aktiv bleiben, sofern ihr mindestens ein Wettbewerb bleibt. Erst beginnen, wenn **Synchronisiert** erscheint und **Offline-Neustart noch nicht bereit** verschwunden ist.

| ID | Aktion | Erwartung |
|---|---|---|
| D01 | Auf A die Verbindung unterbrechen und **Abgleichen** wählen. Den Wechsel zunächst ablehnen, dann **Offline weiterarbeiten** bestätigen. | Erst nach Bestätigung ist die Bearbeitung wieder möglich. **Offlinebetrieb** bleibt erkennbar. |
| D02 | Ein Ergebnis erfassen. Über **Turnier verschieben** die „Reserve“ von Nord nach Süd verschieben. **Alles sichern** wählen. | Beide Änderungen sind auf A sichtbar. Die Reserve ist genau einmal zugeordnet. Die lokale Beameransicht folgt den Ergebnissen. Öffentliche Links können zurückliegen. |
| D03 | Ohne Verbindung dieselbe Seite im gleichen Profil neu laden. Falls gefragt, Offlinebetrieb bestätigen. | Spielnummer, Ergebnis, Tischbelegung, Zuordnung und offene Änderungen sind erhalten. Die Sitzung nicht abmelden. |
| D04 | Netz wieder einschalten. **Abgleichen** wählen und auf **Synchronisiert** warten. Freigeben und in B beide Veranstaltungen prüfen. | Quelle und Ziel sind vollständig aktualisiert. Keine Dublette und kein verlorenes Ergebnis. |
| D05 | Für einen separaten Konflikttest auf A zwei Proben synchronisieren, offline gehen und beide ändern. „Süd“ geöffnet lassen. B nach Ablauf der Sperre von 90 Sekunden seit der letzten Verlängerung nur „Süd“ anders bearbeiten lassen. In B synchronisieren und freigeben, dann A wieder verbinden. | A meldet **Abgleich erforderlich**. Es erfolgt kein stilles Überschreiben. |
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
