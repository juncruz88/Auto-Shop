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

## Stable IDs and centavo migration

The app now keeps a canonical `local_ref`/`record_id` per record and stores money
as integer centavos alongside the legacy peso fields. This is an additive migration:
existing numeric `id` values and the old `amount`, `cost` and `percentage` fields
stay in place for the sideloaded old APK.

Stage 1
(`supabase/migrations/20261203000100_manong_tom_taxi_refs_and_money.sql`)
is that additive part. A fresh Supabase preview branch starts from an empty
database without the legacy tables, so every migration file, Stage 1
included, skips itself with a notice instead of failing; a database with
only some of the seven tables present fails loudly rather than being gated
as if it were complete.

Stage 2, Stage 3 and Stage 4 are drafted but unapplied:

- `supabase/migrations/20261203000150_manong_tom_taxi_local_ref_unique_indexes.sql`
  creates the seven unique `(owner_id, local_ref)` indexes the old APK uses for
  its upsert. It fails before creating any index if duplicate owner/local-ref
  pairs exist.
- `supabase/migrations/20261203000200_manong_tom_taxi_stage3_constraints.sql`
  adds canonical-ID checks and owner-consistent composite foreign keys. It does not
  add a second `record_id` index: `record_id` is constrained to equal the existing
  unique `local_ref`, so the original unique index enforces unique record IDs.
- `supabase/migrations/20261203000300_manong_tom_taxi_stage4_retirement_gate.sql`
  creates a read-only readiness view. It deliberately does not drop tables,
  columns, triggers or constraints.

Apply Stage 2 before Stage 3. Apply Stage 3 only after its
data and compatibility gates pass. Apply Stage 4 as the technical gate, but keep
the old APK retired as a manual release decision; SQL cannot detect which
installed APK builds are still writing.

A fresh Supabase preview branch starts from an empty database without the
legacy tables, so all three files skip themselves with a notice instead of
failing. A database with only some of the tables present fails loudly rather
than being gated as if it were complete.

The
[Stage 2-4 runbook](RUNBOOK.md) has the exact preflight queries, a rollback-safe
dry-run script and rollback steps.

On each device the first launch performs the local additive migration:

1. Existing rows get `local_ref` and `record_id` equal to their old id.
2. Peso fields get a matching integer-centavo value.
3. Child rows resolve their driver and vehicle links by stable reference when the
   old display name or plate matches exactly one parent.

Records that cannot resolve a unique parent stay on the device and are not uploaded.
They are shown under Settings as migration issues. Do not clear local data to make
the warning go away; export the records first.

The dashboard totals, recent activity and driver settlements calculate in integer
centavos. Peso values are converted only when they are displayed; the legacy
`amount`, `cost` and `percentage` fields remain for the old APK.

On a device with unclaimed local records, the first cloud sign-in asks before
claiming them for that account. If the records belonged to another account, cancel
and export them. Switching accounts on a device with local records is blocked rather
than silently wiping them.

The CSV export is a records extract, not a full backup or restore. It now carries
the stable IDs, parent references and centavo values, but it cannot recreate the app.
There is no in-app JSON restore. Cloud sync merges the fetched rows with local rows
that the cloud copy does not contain, so a skipped upload is not silently replaced.

Do not keep using the old APK for cloud sync after this migration. Its full-replace
sync can discard local-only rows; the new client keeps them. The old APK can still
read its legacy columns during a staged rollout, but it should not be the sync client.

## Tests

```bash
npm test
```

The focused tests cover local migration, row merging, invalid money, settlement
shares and the real Supabase migration. The migration test runs against a fresh
in-memory PGlite Postgres, not a live project, and checks both existing-row
backfill and old-APK/new-client compatibility writes.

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
