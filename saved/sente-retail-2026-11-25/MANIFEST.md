# Sente Retail — saved 2026-11-25

Password-free, offline POS / inventory app for a small retail shop, plus a signed installable Android APK.

## Contents
| File | Notes |
| --- | --- |
| `index.html` | The whole app: one offline file, no CDN, data in `localStorage`. Source of truth. |
| `Sente-Retail.apk` | Signed release APK wrapping the same `index.html` in a WebView. |
| `Sente-Retail.apk.idsig` | APK signature file produced by the build. |
| `android/` | Gradle project + `build.sh` wrapper. Copies `index.html` into `assets/www/` before building. |
| `tools/scanner/` | esbuild script that regenerates the inlined iPhone barcode-reader block inside `index.html`. |

## Fingerprints
```
sha256  index.html        ac90411dba69320b449dc6a5874403789e142830016e73f9d6b5c7652ef1141c  (1,355,334 bytes)
sha256  Sente-Retail.apk  a49d1a77a3a2fe5615f33c594303d55955bd3c434eebf38a78f1bfd88892ddcc  (615,087 bytes)
```
The APK embeds this exact `index.html`; verify with:
```
unzip -p Sente-Retail.apk assets/www/index.html | cmp - index.html
```

## Rebuild
```sh
# Android APK
export JAVA_HOME=$(ls -d $HOME/tools/jdk-17* | head -1)
export PATH="$JAVA_HOME/bin:$PATH"
./android/build.sh          # keystore ~/.android/sente.keystore, alias "sente", SDK $HOME/android-sdk

# Regenerate the inlined barcode reader after editing tools/scanner/src
cd tools/scanner && npm i && node build.mjs
```
The scanner is a single inlined `<script>` between `<!--zx-scan-start-->` and `<!--zx-scan-end-->`;
the ZXing wasm is compiled in as base64 via esbuild `define`, so the file stays offline-only.

## Behaviour notes
- Android uses the native `BarcodeDetector`; iPhone falls back to the inlined ZXing reader, then to typed codes.
- Data lives in browser `localStorage` only; backups/snapshots are JSON exports from Settings.
- Deployed build: site `acbd3247-7f9c-4d14-854a-6870f103d6f7`, https://app-0e8q0m.freebuff.site
  (serves an older build; this file was not redeployed after the scanner refactor).

## Known gaps
- Not run on a real iPhone or Android device (no device/emulator with KVM in the build VM).
  Untested there: Safari wasm start-up time, camera behaviour, back button, print dialog,
  Downloads write, safe-area CSS.
- No void/return of a completed sale; no discounts; product expiry is captured but unused.
