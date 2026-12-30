# Flimmer

Ein Startbildschirm für Windows, bedient wie Apple TV oder PlayStation: Netflix, YouTube, Spotify, Twitch und rund 60 weitere Dienste in einer App.

## Installieren

`Flimmer.exe` aus dem [neuesten Release](https://github.com/SteWen1009/flimmer/releases/latest) laden, starten, „Ja“ klicken. Danach meldet sich Flimmer selbst, wenn es ein Update gibt.

Windows zeigt beim ersten Start eventuell „Der Computer wurde durch Windows geschützt“, weil die Datei nicht signiert ist: **Weitere Informationen → Trotzdem ausführen**.

## Tasten

| Taste | Am Startbildschirm | In einer App |
| --- | --- | --- |
| Pfeile, Enter | wählen, öffnen | wählen, anklicken |
| Esc / Rücktaste | zurück | Vollbild verlassen / eine Seite zurück |
| F1 | | Schnellmenü |
| F2 oder Pos1 | | zum Startbildschirm, die App bleibt offen |
| F4 | offene App schließen | App schließen und zum Startbildschirm |
| Buchstaben | Suche starten | |
| Leertaste | Wiedergabe pausieren / fortsetzen | gehört der App |
| F3 / Rechtsklick | Optionen | |
| F5 | | neu laden |
| F11 | Vollbild oder Fenster | Vollbild oder Fenster |

Maus: An den oberen Rand fahren, dort erscheinen „Startseite“ und „Schließen“.

Läuft beim Verlassen ein Video, spielt es unten links klein weiter. Klick darauf macht es wieder groß, ein Klick auf das Cover der Musik zeigt sie im Vollbild.

Controller: Steuerkreuz oder Stick, A öffnet, B geht zurück, Menü-Taste für das Schnellmenü, Ansicht-Taste zum Startbildschirm.

## Neue Version veröffentlichen

1. Nummer in `version.txt` erhöhen
2. Neuigkeiten in `NEU.md` schreiben (stehen in der App beim Update)
3. Auf `main` pushen

GitHub testet, baut und veröffentlicht das Release. Installierte Kopien finden es beim nächsten Start oder nach spätestens 20 Minuten.

## Aufbau

| Ordner | Inhalt |
| --- | --- |
| `src/*.cs` | Windows-Programm (.NET Framework 4.8, WebView2). Jede App läuft in einem eigenen Browserfeld ohne Browser-Oberfläche |
| `src/ui` | Startbildschirm und Schnellmenü. Apps stehen in `catalog.js`, Töne in `sound.js` |
| `src/inject` | Skripte in den Apps: Pfeiltasten (`nav.js`), Medien und Controller (`media.js`), YouTube am Fernseher (`tv.js`) |
| `test` | Tests der Oberfläche: `npm install`, dann `npm test` |

Schneller Probelauf auf Windows: Zweig `schnell` pushen, `[mini]` oder zum Beispiel `[netflix,joyn]` (Suche) in der Commit-Nachricht. Ergebnis liegt im Zweig `probe-schnell`.

Bauen: `dotnet build src/Flimmer.csproj -c Release -o out`

Einstellungen, Anmeldungen und Logdatei liegen unter `%LOCALAPPDATA%\Flimmer`.

## Dank und Hinweise

Die Fernseh-Ansicht von YouTube baut auf Erkenntnissen aus [VacuumTube](https://github.com/shy1132/VacuumTube) (MIT) auf. Schriften: Anybody und Instrument Sans (SIL Open Font License).

Flimmer gehört zu keinem der Dienste. Namen und Icons gehören ihren Inhabern, die Icons lädt die App direkt vom jeweiligen Dienst. Abos und Konten brauchst du wie gewohnt.
