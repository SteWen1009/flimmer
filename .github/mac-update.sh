#!/bin/bash
# Gibt einer Mac-App eine alte Nummer und lässt sie sich selbst aktualisieren: mac-update.sh APP BILDERORDNER
set -uxo pipefail
app=/Applications/Flimmer.app; plist=$app/Contents/Info.plist; bilder=$2
nummer() { plutil -extract CFBundleShortVersionString raw -o - "$plist" 2>/dev/null; }
mkdir -p "$bilder"
neu=$(gh release view --json tagName --jq .tagName | tr -d v)
rm -rf "$app"; ditto "$1" "$app"
plutil -replace CFBundleShortVersionString -string 0.9.0 "$plist"
codesign --force --sign - "$app"
vorher=$(nummer)
open --env FLIMMER_TESTTOKEN="$GH_TOKEN" "$app" --args --updatetest
for i in $(seq 1 45); do sleep 2; [ "$(nummer)" = "$neu" ] && break; done
sleep 12
screencapture -x "$bilder/nach-update.png"
nachher=$(nummer)
laeuft=$(pgrep -x Flimmer | wc -l | tr -d ' ')
reste=$(ls -A /Applications | grep -i flimmer | tr '\n' ' ')
echo "vorher $vorher, nachher $nachher, laufende Programme $laeuft, Ordner: $reste" | tee "$bilder/ergebnis-update.txt"
cp "$HOME/Library/Application Support/Flimmer/flimmer.log" "$bilder/flimmer-update.log"
pkill -x Flimmer
[ "$nachher" = "$neu" ] && [ "$laeuft" = 1 ]
