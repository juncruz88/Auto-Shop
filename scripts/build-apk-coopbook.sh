#!/usr/bin/env bash
# Builds downloads/coopbook.apk from the single-file record book. Its own
# package, label, icons and output file, independent of the other APKs. Signs
# with the debug keystore by default; set COOPBOOK_KEYSTORE (plus alias and
# passwords) to sign with a release key kept outside the repository.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
JAVA_HOME="${JAVA_HOME:-$HOME/tools/jdk}"
ANDROID_HOME="${ANDROID_HOME:-$HOME/tools/android-sdk}"
export PATH="$JAVA_HOME/bin:$PATH"
BUILD_TOOLS="$ANDROID_HOME/build-tools/34.0.0"
PLATFORM="$ANDROID_HOME/platforms/android-34/android.jar"
APP_DIR="$ROOT/android-apk-coopbook"
BUILD="$ROOT/.coopbook-apk-build"
OUT="$ROOT/downloads/coopbook.apk"
VERSION_NAME="${COOPBOOK_VERSION_NAME:-1.0.0}"
VERSION_CODE="${COOPBOOK_VERSION_CODE:-1000000}"

case "$VERSION_CODE" in
  ''|*[!0-9]*) echo "COOPBOOK_VERSION_CODE must be a positive integer"; exit 1 ;;
esac
[ "$VERSION_CODE" -gt 0 ] || { echo "COOPBOOK_VERSION_CODE must be a positive integer"; exit 1; }

# Signing configuration. Passwords are read by apksigner from the environment,
# so they never appear in the command line or the repository.
if [ -n "${COOPBOOK_KEYSTORE:-}" ]; then
  KEYSTORE="$COOPBOOK_KEYSTORE"
  [ -f "$KEYSTORE" ] || { echo "COOPBOOK_KEYSTORE not found: $KEYSTORE"; exit 1; }
  [ -n "${COOPBOOK_KEY_ALIAS:-}" ] || { echo "Set COOPBOOK_KEY_ALIAS with COOPBOOK_KEYSTORE"; exit 1; }
  [ -n "${COOPBOOK_KEYSTORE_PASSWORD:-}" ] || { echo "Set COOPBOOK_KEYSTORE_PASSWORD with COOPBOOK_KEYSTORE"; exit 1; }
  KEY_ALIAS="$COOPBOOK_KEY_ALIAS"
  KEYSTORE_PASS="env:COOPBOOK_KEYSTORE_PASSWORD"
  if [ -n "${COOPBOOK_KEY_PASSWORD:-}" ]; then
    KEY_PASS="env:COOPBOOK_KEY_PASSWORD"
  else
    KEY_PASS="env:COOPBOOK_KEYSTORE_PASSWORD"
  fi
  SIGNING_MODE="release"
else
  # A debug key can only ever be updated by a debug-signed build, and Google
  # Play (or a phone that already has a release install) will refuse it. Make
  # that a deliberate choice rather than a silent fallback.
  if [ "${COOPBOOK_ALLOW_DEBUG_SIGNING:-}" != "1" ]; then
    cat >&2 <<'EOF'
Refusing to sign the Coopbook APK with the debug key.

An APK signed with the debug key cannot be replaced by a release build later:
any phone that installs it needs the same key to accept an update. For a build
you intend to hand out, sign with your own release key instead:

  COOPBOOK_KEYSTORE=/path/to/release.keystore \
  COOPBOOK_KEY_ALIAS=coopbook \
  COOPBOOK_KEYSTORE_PASSWORD=... \
  COOPBOOK_KEY_PASSWORD=... \
  COOPBOOK_VERSION_CODE=1000001 \
  npm run build:apk:coopbook

For a local test build only, set COOPBOOK_ALLOW_DEBUG_SIGNING=1 to accept the
warning and use android-apk/debug.keystore.
EOF
    exit 1
  fi
  echo "WARNING: signing with the debug key (COOPBOOK_ALLOW_DEBUG_SIGNING=1).
This build cannot be updated by a differently signed APK — do not hand it out." >&2
  KEYSTORE="$ROOT/android-apk/debug.keystore"
  [ -f "$KEYSTORE" ] || { echo "Missing debug keystore: $KEYSTORE"; exit 1; }
  KEY_ALIAS="androiddebugkey"
  KEYSTORE_PASS="pass:android"
  KEY_PASS="pass:android"
  SIGNING_MODE="debug"
fi

for tool in "$BUILD_TOOLS/aapt2" "$BUILD_TOOLS/d8" "$BUILD_TOOLS/zipalign" "$BUILD_TOOLS/apksigner"; do
  [ -x "$tool" ] || {
    echo "Missing $tool — install Android build-tools 34.0.0:"
    echo "  yes | \$HOME/tools/android-sdk/cmdline-tools/latest/bin/sdkmanager --sdk_root=\$HOME/tools/android-sdk \"build-tools;34.0.0\" \"platforms;android-34\""
    exit 1
  }
done
[ -f "$PLATFORM" ] || { echo "Missing android.jar — install platforms;android-34"; exit 1; }

echo "1/7 Building the single-file record book"
node "$ROOT/scripts/build-coopbook-html.mjs"

rm -rf "$BUILD"
mkdir -p "$BUILD/assets" "$BUILD/gen" "$BUILD/classes"
cp "$ROOT/downloads/coopbook.html" "$BUILD/assets/index.html"
cp "$APP_DIR/assets/download-hook.js" "$BUILD/assets/download-hook.js"

echo "2/7 Packaging resources"
"$BUILD_TOOLS/aapt2" compile --dir "$APP_DIR/res" -o "$BUILD/res.zip"
"$BUILD_TOOLS/aapt2" link \
  -o "$BUILD/app-unsigned.apk" \
  -I "$PLATFORM" \
  --manifest "$APP_DIR/AndroidManifest.xml" \
  --java "$BUILD/gen" \
  --min-sdk-version 23 \
  --target-sdk-version 34 \
  --version-code "$VERSION_CODE" \
  --version-name "$VERSION_NAME" \
  -A "$BUILD/assets" \
  "$BUILD/res.zip"

echo "3/7 Compiling Java"
find "$BUILD/gen" -name '*.java' > "$BUILD/sources.txt"
find "$APP_DIR/src" -name '*.java' >> "$BUILD/sources.txt"
"$JAVA_HOME/bin/javac" --release 17 -classpath "$PLATFORM" -d "$BUILD/classes" @"$BUILD/sources.txt"

echo "4/7 Dexing"
find "$BUILD/classes" -name '*.class' > "$BUILD/classes.txt"
"$BUILD_TOOLS/d8" --lib "$PLATFORM" --min-api 23 --output "$BUILD" $(cat "$BUILD/classes.txt")

echo "5/7 Aligning"
cp "$BUILD/app-unsigned.apk" "$BUILD/app-dex.apk"
(cd "$BUILD" && zip -q -j app-dex.apk classes.dex)
"$BUILD_TOOLS/zipalign" -f -p 4 "$BUILD/app-dex.apk" "$BUILD/app-aligned.apk"

echo "6/7 Signing ($SIGNING_MODE key)"
mkdir -p "$ROOT/downloads"
"$BUILD_TOOLS/apksigner" sign \
  --ks "$KEYSTORE" \
  --ks-key-alias "$KEY_ALIAS" \
  --ks-pass "$KEYSTORE_PASS" \
  --key-pass "$KEY_PASS" \
  --out "$OUT" \
  "$BUILD/app-aligned.apk"

echo "7/7 Verifying"
# Record which key signed it, so staging the download can refuse to publish a
# debug build without re-reading the certificate.
printf '%s\n' "$SIGNING_MODE" > "$ROOT/downloads/coopbook.apk.signing"
"$BUILD_TOOLS/aapt2" dump badging "$OUT" | sed -n '1p'
"$BUILD_TOOLS/apksigner" verify --print-certs "$OUT" | sed -n '1p'
rm -rf "$BUILD"
echo "APK: $OUT ($(du -h "$OUT" | cut -f1))"
