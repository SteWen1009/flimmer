# How Flimmer works

| Folder | Contents |
| --- | --- |
| [`app/ui`](../app/ui) | Interface for both systems: home screen and quick menu. Apps are listed in `catalog.js`, sounds in `sound.js`, texts in `lang` |
| [`app/inject`](../app/inject) | Scripts inside the apps: arrow keys (`nav.js`), media and mini player (`media.js`), lyrics and queue (`spotify.js`), bar at the top edge (`leave.js`), YouTube's TV view (`tv.js`) |
| [`windows`](../windows) | Windows program: C#, .NET Framework 4.8, WebView2 |
| [`mac`](../mac) | Mac program: Swift, WebKit |
| [`brand`](../brand) | Logo: the original, the mark on its own, versions for light and dark backgrounds, Mac app icon |
| [`test`](../test) | Tests of the interface |

Both programs are only the frame: window, browser panes, keys, updates. Everything you see comes from `app`. Code and documentation are in English.

## Publish a new version

1. Raise the number in `version.txt`
2. Write the news in `NEWS.md`: English on top, the other languages in hidden comments like `<!-- de … -->`. The app shows the part in its own language. Add the English part to `CHANGELOG.md`, too
3. Push to `main`

GitHub tests the interface, builds both programs and operates them on real machines. Only if everything works does the release appear, with `Flimmer.exe` and `Flimmer.dmg`. Installed copies find it at the next start or after 20 minutes at the latest.

## Add a language

1. Copy `app/ui/lang/en.js`, name it after the language (for example `it.js`) and translate the texts. Keep the parts in curly brackets such as `{app}`
2. Add it to `app/ui/say.js`, `windows/Lang.cs`, `mac/Lang.swift` and `CFBundleLocalizations` in `mac/Info.plist`
3. Run `npm test`: it checks that no text is missing and that nothing sticks out in any window shape

Flimmer takes the first language on the system's list that it speaks, otherwise English.

## Build it yourself

- Test the interface: `npm install`, then `npm test`
- Windows: `dotnet build windows/Flimmer.csproj -c Release -o out`
- Mac: `mac/build.sh` (needs only the Xcode tools)

For a quick test run without a release push to the branch `quick`. `[mac]`, `[mini]`, `[both]` or for example `[netflix,joyn]` (search) in the commit message picks the part.

Pictures and logs of the test runs are in the branches `results-windows`, `results-mac`, `results-update`, `results-quick` and `results-quick-mac`.

## Where things are stored

- Windows: settings, sign-ins and log file in `%LOCALAPPDATA%\Flimmer`
- Mac: settings and log file in `~/Library/Application Support/Flimmer`

## Thanks

YouTube's TV view builds on findings from [VacuumTube](https://github.com/shy1132/VacuumTube) (MIT). Fonts: Anybody and Instrument Sans, Unbounded and Onest for Cyrillic (SIL Open Font License).
