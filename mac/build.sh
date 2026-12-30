#!/bin/bash
# Baut out/Flimmer.app und out/Flimmer.dmg für Apple-Chips und Intel. Braucht nur die Xcode-Werkzeuge.
set -euo pipefail
cd "$(dirname "$0")/.."
version=$(tr -d '[:space:]' < version.txt)
paket=out/Flimmer.app
rm -rf out; mkdir -p "$paket/Contents/MacOS" "$paket/Contents/Resources" out/bau

for chip in arm64 x86_64; do
  swiftc -O -swift-version 5 -target $chip-apple-macos13.0 -module-name Flimmer -o out/bau/$chip mac/*.swift
done
lipo -create out/bau/arm64 out/bau/x86_64 -output "$paket/Contents/MacOS/Flimmer"

cp -R app/ui app/inject "$paket/Contents/Resources/"
sed "s/@VERSION@/$version/" mac/Info.plist > "$paket/Contents/Info.plist"

mkdir out/bau/Flimmer.iconset
for g in 16 32 128 256 512; do
  sips -z $g $g mac/icon.png --out out/bau/Flimmer.iconset/icon_${g}x$g.png > /dev/null
  sips -z $((g * 2)) $((g * 2)) mac/icon.png --out out/bau/Flimmer.iconset/icon_${g}x$g@2x.png > /dev/null
done
iconutil -c icns out/bau/Flimmer.iconset -o "$paket/Contents/Resources/Flimmer.icns"

# Ohne bezahltes Entwicklerkonto nur lokal signiert, darum fragt macOS beim ersten Öffnen nach
codesign --force --sign - "$paket"
codesign --verify --deep --strict "$paket"

mkdir out/bau/dmg
cp -R "$paket" out/bau/dmg/
ln -s /Applications out/bau/dmg/Programme
for versuch in 1 2 3; do hdiutil create -quiet -volname Flimmer -srcfolder out/bau/dmg -ov -format UDZO out/Flimmer.dmg && break; sleep 5; done
rm -rf out/bau
ls -lh out
