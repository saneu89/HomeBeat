#!/usr/bin/env bash
# Baut aus dem erzeugten ios/-Ordner (nach `expo prebuild`, Update-Kanal schon gesetzt) eine unsignierte IPA.
# Läuft nur auf macOS: im EAS-Profil „ios-sideload“ und im GitHub-Workflow „iOS IPA“. Aufruf: bash scripts/build-unsigned-ipa.sh <Ziel.ipa>
set -euo pipefail
export LANG=en_US.UTF-8
cd "$(dirname "$0")/.."
target="$PWD/${1:?Zieldatei fehlt}"
out="$PWD/ios/build"

(cd ios && pod install)
# Signiert wird erst beim Installieren (SideStore, Sideloadly) mit der eigenen Apple-ID.
xcodebuild -workspace ios/HomeBeat.xcworkspace -scheme HomeBeat -configuration Release \
  -sdk iphoneos -destination 'generic/platform=iOS' -derivedDataPath "$out" -quiet \
  CODE_SIGNING_ALLOWED=NO build

app="$out/Build/Products/Release-iphoneos/HomeBeat.app"
# Lieber hier scheitern als mit einer App, die nicht startet oder keine Updates bekommt.
test -f "$app/main.jsbundle" || { echo 'Der JavaScript-Teil fehlt in der App.'; exit 1; }
channel=$(/usr/libexec/PlistBuddy -c 'Print :EXUpdatesRequestHeaders:expo-channel-name' "$app/Expo.plist")
runtime=$(/usr/libexec/PlistBuddy -c 'Print :EXUpdatesRuntimeVersion' "$app/Expo.plist")
version=$(node -p 'require("./app.json").expo.version')
test "$channel" = preview || { echo "Falscher Update-Kanal: $channel"; exit 1; }
[ "$runtime" = "$version" ] || { echo "Falsche Laufzeit-Version: $runtime statt $version"; exit 1; }

rm -rf "$out/ipa" "$target"
mkdir -p "$out/ipa/Payload"
cp -R "$app" "$out/ipa/Payload/"
(cd "$out/ipa" && zip -qry "$target" Payload)
echo "Fertig: $target (Version $version, Kanal $channel)"
