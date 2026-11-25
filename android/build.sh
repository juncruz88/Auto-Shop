#!/usr/bin/env bash
# Builds Sente-Retail.apk from ../index.html, wrapped in a WebView.
# Toolchain: JDK 17, Android SDK platform 34 + build-tools 34.0.0.
#   JAVA_HOME   optional, defaults to ~/tools/jdk-17*
#   ANDROID_SDK_ROOT optional, defaults to ~/android-sdk
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
PROJECT="$(cd "$ROOT/.." && pwd)"

if [ -z "${JAVA_HOME:-}" ]; then
  JAVA_HOME="$(ls -d "$HOME"/tools/jdk-17* 2>/dev/null | head -1)"
fi
SDK="${ANDROID_SDK_ROOT:-$HOME/android-sdk}"
BUILD_TOOLS="$SDK/build-tools/34.0.0"
PLATFORM="$SDK/platforms/android-34/android.jar"
export PATH="$JAVA_HOME/bin:$PATH"

for tool in "$BUILD_TOOLS/aapt2" "$BUILD_TOOLS/d8" "$BUILD_TOOLS/zipalign" \
            "$BUILD_TOOLS/apksigner" "$PLATFORM"; do
  [ -e "$tool" ] || { echo "Missing $tool — install SDK platform 34 and build-tools 34.0.0" >&2; exit 1; }
done

OUT="$ROOT/build"
rm -rf "$OUT"
mkdir -p "$OUT/assets/www" "$OUT/gen" "$OUT/classes" "$OUT/dex"

# index.html at the project root is the single source of truth for the app.
cp "$PROJECT/index.html" "$OUT/assets/www/index.html"
cp "$ROOT/webview-shim.js" "$OUT/assets/webview-shim.js"

"$BUILD_TOOLS/aapt2" compile --dir "$ROOT/res" -o "$OUT/res.zip"
"$BUILD_TOOLS/aapt2" link \
  -o "$OUT/base.apk" \
  -I "$PLATFORM" \
  --manifest "$ROOT/AndroidManifest.xml" \
  -A "$OUT/assets" \
  --java "$OUT/gen" \
  --min-sdk-version 24 \
  --target-sdk-version 34 \
  --version-code 1 \
  --version-name 1.0 \
  "$OUT/res.zip"

javac -nowarn --release 11 -cp "$PLATFORM" -d "$OUT/classes" \
  $(find "$ROOT/src" "$OUT/gen" -name '*.java')

"$BUILD_TOOLS/d8" --release --min-api 24 --lib "$PLATFORM" \
  --output "$OUT/dex" $(find "$OUT/classes" -name '*.class')

python3 - "$OUT/base.apk" "$OUT/dex/classes.dex" <<'PY'
import sys, zipfile
apk, dex = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(apk, "a", zipfile.ZIP_DEFLATED) as z:
    z.write(dex, "classes.dex")
PY

"$BUILD_TOOLS/zipalign" -f -p 4 "$OUT/base.apk" "$OUT/aligned.apk"

# Sideloading key. Regenerated only if missing, so updates keep the same signature.
KEYSTORE="${SENTE_KEYSTORE:-$HOME/.android/sente.keystore}"
if [ ! -f "$KEYSTORE" ]; then
  mkdir -p "$(dirname "$KEYSTORE")"
  keytool -genkeypair -keystore "$KEYSTORE" -alias sente \
    -storepass android -keypass android -keyalg RSA -keysize 2048 -validity 10950 \
    -dname "CN=Sente Retail, O=Sente Retail, C=PH"
fi

"$BUILD_TOOLS/apksigner" sign \
  --ks "$KEYSTORE" --ks-key-alias sente \
  --ks-pass pass:android --key-pass pass:android \
  --out "$PROJECT/Sente-Retail.apk" "$OUT/aligned.apk"

"$BUILD_TOOLS/apksigner" verify --print-certs "$PROJECT/Sente-Retail.apk" | head -4
ls -lh "$PROJECT/Sente-Retail.apk"
