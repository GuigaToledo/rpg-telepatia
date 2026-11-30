#!/usr/bin/env bash
# Monta e assina o APK sem Gradle. Precisa de ANDROID_HOME, Java e das variáveis
# KEYSTORE (arquivo .p12) e KEYSTORE_PASS.
set -euo pipefail
cd "$(dirname "$0")"

PLATFORM="$ANDROID_HOME/platforms/android-34/android.jar"
TOOLS="$ANDROID_HOME/build-tools/$(ls "$ANDROID_HOME/build-tools" | sort -V | tail -1)"
VERSION_CODE="${VERSION_CODE:-1}"
# DEBUG=1 gera o APK de teste, com o depurador do WebView ligado (nunca é publicado).
NAME=RpgTelepatia
DEBUG_FLAG=""
if [ -n "${DEBUG:-}" ]; then NAME=RpgTelepatia-teste; DEBUG_FLAG=--debug-mode; fi

rm -rf build
mkdir -p build/res/mipmap-xxxhdpi build/classes build/dex
cp ../img/icon-192.png build/res/mipmap-xxxhdpi/ic_launcher.png

"$TOOLS/aapt2" compile --dir build/res -o build/res.zip
"$TOOLS/aapt2" link -o build/base.apk -I "$PLATFORM" --manifest AndroidManifest.xml \
  --min-sdk-version 26 --target-sdk-version 34 \
  --version-code "$VERSION_CODE" --version-name "1.0.$VERSION_CODE" $DEBUG_FLAG build/res.zip

javac -encoding utf-8 --release 11 -classpath "$PLATFORM" -d build/classes $(find src -name '*.java')
"$TOOLS/d8" --release --min-api 26 --lib "$PLATFORM" --output build/dex $(find build/classes -name '*.class')
(cd build/dex && zip -q ../base.apk classes.dex)

"$TOOLS/zipalign" -f -p 4 build/base.apk build/aligned.apk
"$TOOLS/apksigner" sign --ks "$KEYSTORE" --ks-pass env:KEYSTORE_PASS --out "build/$NAME.apk" build/aligned.apk
"$TOOLS/apksigner" verify "build/$NAME.apk"
ls -l "build/$NAME.apk"
