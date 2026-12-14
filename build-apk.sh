#!/usr/bin/env bash
# Build and sign pos-app.apk from pos-app.html.
#
#   ./build-apk.sh                add 1 to the minor version and the code, then build
#   ./build-apk.sh --version 1.40 set the name to 1.40 and add 1 to the code
#   ./build-apk.sh --no-bump      build with the versions already in the files
#
# The tools (JDK 17, build-tools 34, platform 34) are downloaded to AT_HOME
# when they are missing. AT_HOME defaults to /tmp/android-tools, which is
# empty at the start of a new session.
# The APK is signed with android/keystore/pos.keystore, so it installs over
# the old app and keeps its data.

set -euo pipefail
cd "$(dirname "$0")"

AT_HOME="${AT_HOME:-/tmp/android-tools}"
JDK="$AT_HOME/jdk"
ANDROID_JAR="$AT_HOME/android.jar"
DOWNLOADS="$AT_HOME/downloads"

MANIFEST="android/AndroidManifest.xml"
KEYSTORE="android/keystore/pos.keystore"
HTML="pos-app.html"
APK="pos-app.apk"
KS_PASS="${KS_PASS:-tindahan}"

# The phone already has the app with this key. A new key would block the update.
EXPECTED_SHA256="${EXPECTED_SHA256:-a968d47d7931e5eed6a547ad6954d593fad4395bb2464315b4270f1921beb6c5}"

JDK_URL="https://api.adoptium.net/v3/binary/latest/17/ga/linux/x64/jdk/hotspot/normal/eclipse"
BUILD_TOOLS_URL="https://dl.google.com/android/repository/build-tools_r34-linux.zip"
REPO_XML_URL="https://dl.google.com/android/repository/repository2-3.xml"

NEW_NAME=""
DO_BUMP=1

say() { echo "==> $*"; }
die() { echo "ERROR: $*" >&2; exit 1; }
need() { command -v "$1" >/dev/null 2>&1 || die "$1 is not installed"; }

while [ $# -gt 0 ]; do
  case "$1" in
    --version) NEW_NAME="${2:-}"; [ -n "$NEW_NAME" ] || die "--version needs a value like 1.40"; shift 2 ;;
    --no-bump) DO_BUMP=0; shift ;;
    -h|--help) sed -n '2,/^$/p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) die "unknown option $1. Run $0 --help" ;;
  esac
done

for t in curl unzip zip python3; do need "$t"; done
for f in "$HTML" "$MANIFEST" "$KEYSTORE"; do [ -f "$f" ] || die "$f not found"; done

# ---------- the new version ----------

CODE_NOW=$(sed -n 's/.*android:versionCode="\([0-9]*\)".*/\1/p' "$MANIFEST" | head -1)
NAME_NOW=$(sed -n 's/.*android:versionName="\([0-9.]*\)".*/\1/p' "$MANIFEST" | head -1)
[ -n "$CODE_NOW" ] && [ -n "$NAME_NOW" ] || die "no version in $MANIFEST"

if [ -n "$NEW_NAME" ]; then
  NAME="$NEW_NAME"
elif [ "$DO_BUMP" = 1 ]; then
  NAME="${NAME_NOW%.*}.$(( ${NAME_NOW##*.} + 1 ))"
else
  NAME="$NAME_NOW"
fi

if [ "$DO_BUMP" = 1 ] || [ -n "$NEW_NAME" ]; then
  CODE=$(( CODE_NOW + 1 ))
else
  CODE="$CODE_NOW"
fi

case "$NAME" in
  *[!0-9.]*|.*|*.) die "bad version name: $NAME" ;;
esac

# ---------- the tools ----------

if [ ! -x "$JDK/bin/java" ]; then
  say "JDK 17 not found. Downloading to $JDK ..."
  mkdir -p "$JDK" "$DOWNLOADS"
  curl -fsSL --retry 2 -o "$DOWNLOADS/jdk.tar.gz" "$JDK_URL" || die "JDK download failed"
  tar -xzf "$DOWNLOADS/jdk.tar.gz" -C "$JDK" --strip-components=1 || die "cannot unpack the JDK"
  rm -f "$DOWNLOADS/jdk.tar.gz"
fi

BUILD_TOOLS=$(find "$AT_HOME/bt" -maxdepth 1 -mindepth 1 -type d 2>/dev/null | head -1 || true)
if [ -z "$BUILD_TOOLS" ] || [ ! -x "$BUILD_TOOLS/aapt2" ]; then
  say "Build-tools 34 not found. Downloading to $AT_HOME/bt ..."
  rm -rf "$AT_HOME/bt" && mkdir -p "$AT_HOME/bt" "$DOWNLOADS"
  curl -fsSL --retry 2 -o "$DOWNLOADS/bt34.zip" "$BUILD_TOOLS_URL" || die "build-tools download failed"
  unzip -q "$DOWNLOADS/bt34.zip" -d "$AT_HOME/bt" || die "cannot unpack build-tools"
  rm -f "$DOWNLOADS/bt34.zip"
  BUILD_TOOLS=$(find "$AT_HOME/bt" -maxdepth 1 -mindepth 1 -type d | head -1)
  [ -x "$BUILD_TOOLS/aapt2" ] || die "no aapt2 in the build-tools zip"
fi

if [ ! -f "$ANDROID_JAR" ]; then
  say "Platform 34 not found. Downloading android.jar to $AT_HOME ..."
  mkdir -p "$DOWNLOADS"
  curl -fsSL --retry 2 -o "$DOWNLOADS/repo.xml" "$REPO_XML_URL" || die "cannot read the Android repository list"
  plat_url=$(python3 - "$DOWNLOADS/repo.xml" <<'PY'
import re, sys
s = open(sys.argv[1], encoding='utf-8', errors='ignore').read()
for m in re.finditer(r'<remotePackage path="platforms;android-34".*?</remotePackage>', s, re.S):
    for u in re.findall(r'<url>([^<]+)</url>', m.group(0)):
        print(u)
    break
PY
)
  [ -n "$plat_url" ] || die "no platform 34 in the repository list"
  curl -fsSL --retry 2 -o "$DOWNLOADS/plat34.zip" "https://dl.google.com/android/repository/$plat_url" || die "platform download failed"
  unzip -q "$DOWNLOADS/plat34.zip" -d "$DOWNLOADS/plat34" || die "cannot unpack the platform"
  found=$(find "$DOWNLOADS/plat34" -maxdepth 2 -name android.jar | head -1)
  [ -n "$found" ] || die "no android.jar in the platform zip"
  mv "$found" "$ANDROID_JAR"
  rm -rf "$DOWNLOADS/plat34" "$DOWNLOADS/plat34.zip" "$DOWNLOADS/repo.xml"
fi

export JAVA_HOME="$JDK"
export PATH="$JDK/bin:$BUILD_TOOLS:$PATH"
for t in javac d8 aapt2 zipalign apksigner; do need "$t"; done

# ---------- the version, in both files ----------

sed -i "s/android:versionCode=\"[0-9]*\"/android:versionCode=\"$CODE\"/;s/android:versionName=\"[0-9.]*\"/android:versionName=\"$NAME\"/" "$MANIFEST"
grep -q "android:versionCode=\"$CODE\"" "$MANIFEST" && grep -q "android:versionName=\"$NAME\"" "$MANIFEST" \
  || die "cannot write the version into $MANIFEST"

sed -i "s/\(id=\"appVersion\">Version \)[0-9.]*/\1$NAME/" "$HTML"
grep -q "id=\"appVersion\">Version $NAME<" "$HTML" || die "cannot write the version into $HTML"

say "Version $NAME (code $CODE)"

# ---------- build ----------

WORK="$AT_HOME/work.$$"
rm -rf "$WORK"
mkdir -p "$WORK/classes" "$WORK/dex" "$WORK/assets"
trap 'rm -rf "$WORK"' EXIT

cp "$HTML" "$WORK/assets/pos.html"

say "Compiling Java ..."
javac -nowarn -source 8 -target 8 -classpath "$ANDROID_JAR" -d "$WORK/classes" \
  $(find android/src -name '*.java') || die "javac failed"

say "Making classes.dex ..."
d8 --lib "$ANDROID_JAR" --min-api 23 --output "$WORK/dex" \
  $(find "$WORK/classes" -name '*.class') || die "d8 failed"

say "Packing resources ..."
aapt2 compile --dir android/res -o "$WORK/res.zip" || die "aapt2 compile failed"
aapt2 link -o "$WORK/base.apk" -I "$ANDROID_JAR" \
  --manifest "$MANIFEST" -A "$WORK/assets" \
  --min-sdk-version 23 --target-sdk-version 34 \
  --version-code "$CODE" --version-name "$NAME" "$WORK/res.zip" || die "aapt2 link failed"

zip -q -j "$WORK/base.apk" "$WORK/dex/classes.dex" || die "cannot add classes.dex"
zipalign -f 4 "$WORK/base.apk" "$WORK/aligned.apk" || die "zipalign failed"

say "Signing ..."
apksigner sign --ks "$KEYSTORE" --ks-pass "pass:$KS_PASS" --key-pass "pass:$KS_PASS" \
  --out "$APK" "$WORK/aligned.apk" || die "apksigner failed"
rm -f "$APK.idsig"

# ---------- check the result ----------

certs=$(apksigner verify --min-sdk-version 23 --print-certs "$APK") || die "the APK signature does not verify"
GOT_SHA256=$(printf '%s\n' "$certs" | sed -n 's/.*certificate SHA-256 digest: //p' | head -1)
[ "$GOT_SHA256" = "$EXPECTED_SHA256" ] \
  || die "the signer is $GOT_SHA256 but must be $EXPECTED_SHA256. The phone would refuse the update."

APK_HTML_SHA=$(unzip -p "$APK" assets/pos.html | sha256sum | cut -d' ' -f1)
[ "$APK_HTML_SHA" = "$(sha256sum "$HTML" | cut -d' ' -f1)" ] || die "the HTML inside the APK differs from $HTML"

echo
echo "Done: $APK"
echo "  version     $NAME (code $CODE)"
echo "  size        $(wc -c < "$APK") bytes"
echo "  apk sha256  $(sha256sum "$APK" | cut -d' ' -f1)"
echo "  html sha256 $APK_HTML_SHA"
echo "  signer      $GOT_SHA256"
