# So ist Flimmer aufgebaut

| Ordner | Inhalt |
| --- | --- |
| [`app/ui`](../app/ui) | Oberfläche für beide Systeme: Startbildschirm und Schnellmenü. Apps stehen in `catalog.js`, Töne in `sound.js` |
| [`app/inject`](../app/inject) | Skripte in den Apps: Pfeiltasten (`nav.js`), Medien und Mini-Player (`media.js`), Songtext und Warteschlange (`spotify.js`), Leiste am oberen Rand (`leave.js`), YouTube am Fernseher (`tv.js`) |
| [`windows`](../windows) | Windows-Programm: C#, .NET Framework 4.8, WebView2 |
| [`mac`](../mac) | Mac-Programm: Swift, WebKit |
| [`test`](../test) | Tests der Oberfläche |

Beide Programme sind nur der Rahmen: Fenster, Browserfelder, Tasten, Updates. Alles, was man sieht, kommt aus `app`.

## Neue Version veröffentlichen

1. Nummer in `version.txt` erhöhen
2. Neuigkeiten in `NEU.md` schreiben (stehen in der App beim Update)
3. Auf `main` pushen

GitHub testet die Oberfläche, baut beide Programme und bedient sie auf echten Rechnern. Nur wenn alles klappt, erscheint das Release mit `Flimmer.exe` und `Flimmer.dmg`. Installierte Kopien finden es beim nächsten Start oder nach spätestens 20 Minuten.

## Selbst bauen

- Oberfläche testen: `npm install`, dann `npm test`
- Windows: `dotnet build windows/Flimmer.csproj -c Release -o out`
- Mac: `mac/build.sh` (braucht nur die Xcode-Werkzeuge)

Schneller Probelauf ohne Release: Zweig `schnell` pushen. `[mac]`, `[mini]`, `[beide]` oder zum Beispiel `[netflix,joyn]` (Suche) in der Commit-Nachricht wählt den Teil. Ergebnisse liegen in den Zweigen `probe-schnell` und `probe-macos-…`.

## Wo liegt was auf dem Rechner?

- Windows: Einstellungen, Anmeldungen und Logdatei unter `%LOCALAPPDATA%\Flimmer`
- Mac: Einstellungen und Logdatei unter `~/Library/Application Support/Flimmer`

## Dank

Die Fernseh-Ansicht von YouTube baut auf Erkenntnissen aus [VacuumTube](https://github.com/shy1132/VacuumTube) (MIT) auf. Schriften: Anybody und Instrument Sans (SIL Open Font License).
