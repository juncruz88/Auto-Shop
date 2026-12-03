# Manong Tom Taxi — app packaging

Packages the single-file Manong Tom Taxi app as an Android APK and an iOS
home-screen web app. It is completely separate from Ridgeline: its own package
(`ph.manongtom.taxi`), icons, manifest, APK and PWA staging folder.

## Source file

Put the app at either of these paths (the first one wins):

- `apps/manong-tom-taxi/index.html`
- `manong_tom_taxi_cloud_v1_menu_fixed_v9.html` (project root)

The file is embedded unchanged. The PWA copy gets `manifest.webmanifest`,
Apple install tags and the service worker added at build time.

## Android APK

```bash
npm run icons:manongtom        # only needed once, or after changing the icon
npm run build:apk:manongtom    # writes downloads/manong-tom-taxi.apk
```

Version with `MANONG_VERSION_NAME` and `MANONG_VERSION_CODE`:

```bash
MANONG_VERSION_NAME=1.0.1 MANONG_VERSION_CODE=1000001 npm run build:apk:manongtom
```

By default the APK is debug-signed with `android-apk/debug.keystore` for
sideloading. It needs the Android SDK build-tools 34.0.0 and platform 34 (see
the error the script prints for the install command).

To sign a build you share or update, point the script at a release key kept
outside the repository. The release keystore and passwords are read from the
environment, never from a committed file:

```bash
MANONG_KEYSTORE=/secure/manongtom-release.jks \
MANONG_KEY_ALIAS=manongtom \
MANONG_KEYSTORE_PASSWORD='your-store-password' \
MANONG_KEY_PASSWORD='your-key-password' \
  npm run build:apk:manongtom
```

`MANONG_KEY_PASSWORD` can be omitted when it matches the store password. Never
commit the keystore or its passwords; the ignore rules cover new `.jks` and
`.keystore` files.

If you switch from the debug key to a release key, uninstall the debug build
first, because Android rejects an update signed by a different key.

The WebView only intercepts `app.local`; Supabase and the CDN stay on the
network, so sign-in and sync need internet. Local records still work offline.

The wrapper supplies what the page expects from a browser: `alert` and
`confirm` appear as native dialogs (so Clear local data asks before wiping),
and Export CSV reads the blob in the page and opens the system save dialog as
a `.csv` file.

## iOS home-screen app (PWA)

iOS cannot install an APK. The same app installs from Safari with
Share → Add to Home Screen, using the manifest and Apple tags:

```bash
npm run prepare:manongtom      # writes dist-manongtom/
```

Host `dist-manongtom/` at an HTTPS origin (the command above also builds it),
open that URL in Safari on the iPhone, then Share → Add to Home Screen. The
manifest supplies the name, green theme and icons; the service worker keeps the
shell available offline, while Supabase requests always go to the network.

A native iOS build would need macOS, Xcode and Apple Developer signing, which
this workspace cannot provide.

## Supabase migrations

Stage 1
(`supabase/migrations/20261203000100_manong_tom_taxi_refs_and_money.sql`) is
the additive canonical-ID/centavo migration; Stage 2, Stage 3 and Stage 4 are
its guarded follow-ups, described in [RUNBOOK.md](RUNBOOK.md). A fresh
Supabase preview branch starts from an empty database without the legacy
tables, so every migration file, Stage 1 included, skips itself with a notice
instead of failing. A database with only some of the seven tables present
fails loudly rather than being gated as if it were complete.
