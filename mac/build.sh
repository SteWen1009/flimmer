#!/bin/bash
# Builds out/Flimmer.app and out/Flimmer.dmg for Apple silicon and Intel. Needs only the Xcode tools.
set -euo pipefail
cd "$(dirname "$0")/.."
version=$(tr -d '[:space:]' < version.txt)
bundle=out/Flimmer.app
rm -rf out; mkdir -p "$bundle/Contents/MacOS" "$bundle/Contents/Resources" out/build

for arch in arm64 x86_64; do
  swiftc -O -swift-version 5 -target $arch-apple-macos13.0 -module-name Flimmer -o out/build/$arch mac/*.swift
done
lipo -create out/build/arm64 out/build/x86_64 -output "$bundle/Contents/MacOS/Flimmer"

cp -R app/ui app/inject "$bundle/Contents/Resources/"
sed "s/@VERSION@/$version/" mac/Info.plist > "$bundle/Contents/Info.plist"

mkdir out/build/Flimmer.iconset
for size in 16 32 128 256 512; do
  sips -z $size $size brand/app-icon-mac.png --out out/build/Flimmer.iconset/icon_${size}x$size.png > /dev/null
  sips -z $((size * 2)) $((size * 2)) brand/app-icon-mac.png --out out/build/Flimmer.iconset/icon_${size}x$size@2x.png > /dev/null
done
iconutil -c icns out/build/Flimmer.iconset -o "$bundle/Contents/Resources/Flimmer.icns"

# Without a paid developer account the app is only signed locally, so macOS asks when it is first opened
codesign --force --sign - "$bundle"
codesign --verify --deep --strict "$bundle"

mkdir out/build/dmg
cp -R "$bundle" out/build/dmg/
ln -s /Applications out/build/dmg/Applications
for attempt in 1 2 3; do hdiutil create -quiet -volname Flimmer -srcfolder out/build/dmg -ov -format UDZO out/Flimmer.dmg && break; sleep 5; done
rm -rf out/build
ls -lh out
