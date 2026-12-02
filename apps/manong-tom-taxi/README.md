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

The APK is debug-signed with `android-apk/debug.keystore` for sideloading. It
needs the Android SDK build-tools 34.0.0 and platform 34 (see the error the
script prints for the install command). The WebView only intercepts
`app.local`; Supabase and the CDN stay on the network, so sign-in and sync need
internet. Local records still work offline.

The wrapper supplies what the page expects from a browser: `alert`, `confirm`
and `prompt` appear as native dialogs (so Clear local data asks before wiping),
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
