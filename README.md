# Tally — store operations

A till for a small shop that runs on a phone. Scan a product's barcode or QR
code with the camera to ring it up, keep the stock list honest, and read the
day, month and year back in reports.

- **Sell** — camera scanning (EAN, UPC, Code 128/39/93, ITF, Codabar, QR) with a
  manual code field as a fallback, search by name, basket with quantities, and
  a payment step that takes the cash handed over and works out the change
  before the sale is filed and the units leave stock.
- **Inventory** — up to **2,000 items**, each with name, category, barcode,
  selling price, cost price, stock and a low-stock threshold. Each item also
  shows how many days its stock will last at the rate it sold over the last
    two weeks; 3 days or less stands out in amber. An item with no sale in that
  time, or none in stock, shows no figure. **Receive stock** records a delivery
  in one step: pick the items, type the pieces that arrived and the total cost
  paid, and Tally adds the stock, sets each cost price and records the money
  out unless you untick **Money out of the drawer**. Search, filter by low/out
  of stock, nudge stock with ±, edit or delete in a sheet, or load a whole
  catalogue from a CSV file (see below).
- **Reports** — daily, monthly and yearly views with revenue, sales, units,
  average sale, profit, a revenue-per-hour/day/month chart, best sellers and
  the day's individual sales, each of which can be restored to put its units
  back in stock. Every period can be stepped forward and back. On the daily view,
  **Money out** records cash taken from the drawer under a kind — Stock, Bills,
  Transport or Other — and splits the day's money out by kind. It records on the
  day you are viewing, so a past day can be filled in. A **Tax summary**
  card for the year you are viewing lists gross sales, cost of goods, gross
  profit and money out for each quarter, and **Export CSV** saves it as
  `tally-tax-2026.csv` the same way as a backup file. Every row of that file
  carries the store name, owner, TIN and address from Settings, so the file
  says whose sales it holds. If a month of that year
  was kept as a file and is not on the phone, the card warns which months are
  missing from the figures. It also warns when items sold that year had no
  cost price, because cost and profit are then too low. **Fix cost prices** on
  that warning takes a cost price for each of those items and fills it into the
  year's sales that had none and into Inventory, so the year's cost of goods and
  gross profit count them. The note after saving has an **Undo** button that puts
  the changed sales and Inventory costs back in one tap.
- **Utang** — at payment, tap **Utang** instead of cash, then pick a name
  from the utang list or type a new one. The sale is recorded, the units leave
  stock and the money goes on that person's list. Tap a name to see what they
  took and what they paid, then **Record payment**: the amount starts at the
  whole balance, so a full payment is one
  tap, and typing another number records a part payment. A wrong payment has
  an Undo in the note, and **Remove** on the payment in that person's list
  takes it off at any time; tap **Tap again** to be sure. Names group without
  their case, so "Nena" and "nena" are one person. Each person shows how many
  days their oldest unpaid sale has been open; 30 days or more stands out in
  amber, and the top card names the oldest utang.
- **Settings** — set the store name, owner name, TIN and address (the last
  three go on the tax export), pick the currency, set the default
  low-stock alert, set a 4-digit PIN lock that Tally asks for when it opens and
  after it sits in the background for a minute, keep a month of sales as a
  file, take it off the phone once the file is there or load one back, download
  a full backup, send that backup off the phone to Drive, email or a chat,
  restore one on another phone, remove the sample data or reset
  items and sales. The PIN stays on this phone and is not in backups.

## Backup & restore

Settings → **Download backup** writes one JSON file with every item, sale and
setting. Inside the Android app the file goes to the phone's Documents folder and
Tally says where it went; in a browser it is a download. **Send backup** puts the
same file into the phone's share sheet, so it can go to Drive, email or a chat
and leave the phone; a lost phone then does not take the shop book with it. In a
browser that supports sharing files it uses the same share sheet, and otherwise
downloads the file. When the phone blocks
that folder, Tally opens the phone's own folder picker and writes into the
folder the user chooses, then remembers it for the next file. There the new
file is written beside the old one, its size is read back, and only then does
it take the old file's name, so a save that fails loses nothing. A save that
still cannot be written says so instead of failing without a word.
**Restore automatic backup** reads back the file Tally writes by itself, so a
reset phone needs no folder hunt. It shows the same confirmation as a picked
file and replaces nothing until you confirm. Tally also keeps one copy from
each of the last seven days (`tally-auto-2026-12-12.json`), written at the
first save of that day, and the Settings page lists them so an older day can be
restored the same way. A day copy holds every item and setting, but only the
last 31 days of sales, so it stays small however long the shop trades. A
restore from a day copy keeps the sales already on the phone, so an older month
is never taken away. The list is read from the folder by date name, not from
the app's memory, so the copies are still there after a reinstall. A bad state
on one day cannot erase the days before it. The trim reads every day file in
the folder, so a copy the phone refused to delete is tried again at the next
save, however old it is. Space, for a 2,000 item shop: a copy is 0.3 MB with
no sales, 0.4 MB with 20 sales a day and 0.6 MB with 60 sales a day, because
only the last 31 days of sales go in. That is 2.3 to 4.2 MB for the seven, where
the one file holds every sale (0.3 MB, 1.4 MB and 3.4 MB in the same three
cases). Copies written by an older Tally hold every sale, and the next save of
their day does not rewrite them: they go one by one as the week moves on.
**Restore from backup** reads it back, shows what the file holds and replaces
this device's data only after you confirm. Restoring keeps the store name and
currency from the file, so both phones read the same way.

## Importing a CSV

Inventory → **Import CSV** takes a spreadsheet export or pasted rows. The first
row names the columns; order does not matter and unknown columns are ignored.
Recognised names include `name` (required), `barcode`, `price`, `cost`,
`stock`, `category` and `low_stock`, plus common spellings such as *item*,
*sku*, *srp*, *buying price* or *qty*. Prices may carry a currency sign and
thousands separators (`₱1,299.00`); quoted fields, `;` and tab separators work
too. Rows without a name, with a non-numeric price or stock, or whose barcode
is already in the inventory are skipped and reported before anything is
saved. The sheet also offers a template CSV to start from, saved the same way
as the backup.

Utang is kept with the rest of the shop, so it travels in both backups. A
restore from a day copy keeps the payments made after that day, the same way it
keeps the newer sales.

Everything is stored in `localStorage`, so there is no account and no server:
the shop's data lives in the browser on the device that rang it up. Camera
access needs https (or `localhost`).

The shop keeps two kinds of file. `tally:v1` holds the settings, the item list
and the utang payments, so it stays the size of the catalogue however long the
shop trades. Each
month of sales has its own file, `tally:sales:2026-11`, so a sale writes its own
month and never rewrites the whole history. Every file keeps the text from
before its newest save as `…:prev`. If a save cannot be read, the app opens that
copy and says so in a bar above the page. If a save cannot be written at all,
the bar turns red and offers a backup download, so a full or blocked phone
storage never hides the loss.

Settings → **Sales by month** lists each month with its sales and revenue.
**Keep as file** saves that month as a JSON file: inside the Android app it is
written to the phone's Documents folder and Tally checks its size before it says
the month is safe, while in a browser the file is a download. The month then
stays on the phone until you look for the file and tap
**File is there — remove … sales**, which frees the space; a save that never
lands loses nothing. **Load a sales file** puts the sales back into the reports.
A month file holds sales only, so loading one never replaces the items or
settings.

## Android app (APK)

`tally.apk` in the project root is a sideloadable build of the same app inside a
Capacitor shell: camera scanning, the full inventory and reports, and the
backup/restore flow all work, with data kept on the phone.

- Copy it to the phone, tap it, and allow "install unknown apps" for the app
  doing the opening when Android asks.
- It is signed with one fixed key, so a new build installs over the old one and
  keeps its data. The next APK updates the app already on the phone; no
  uninstall, no lost shop.
- The key file and its password are **not** in this repository. They sit in the
  project secrets, and `bun run android:key` writes them into `android/` for the
  build alone; both files are ignored by git. A copy of this repository cannot
  sign an update for the app on the phone.
- Keep one copy of the key file somewhere safe, apart from this repository. If it
  is lost, a later build carries a different signature, and Android then asks for
  an uninstall, which erases the shop's data.
- This key is for personal sideloading only, never for a Play Store upload.

Set these secrets first (Settings → Project settings → Secrets):

| Secret | Value |
| --- | --- |
| `TALLY_KEYSTORE_BASE64` | the key file as base64: `base64 -w0 tally-signing.jks` |
| `TALLY_STORE_PASSWORD` | the key store password |
| `TALLY_KEY_ALIAS` | the name of the key inside the store (optional) |
| `TALLY_KEY_PASSWORD` | the key password (optional, defaults to the store password) |

An APK build without the key stops with a clear error, so no APK ever leaves
with another signature.
- Rebuilding needs JDK 21 and the Android SDK (platform 35, build-tools 35):

```sh
bun install
bun run android:apk    # raise the version, web build, cap sync, Gradle assembleDebug
# → android/app/build/outputs/apk/debug/app-debug.apk
```

Export `JAVA_HOME` and `ANDROID_HOME` first.

`bun run android:apk` runs `scripts/android-key.mjs` first, which writes the key
file and `android/keystore.properties` from the project secrets. Then
`scripts/android-version.mjs` raises `versionCode` by one and the patch of
`versionName` with it, so every build is newer than the last and Android accepts
it as an update. Gradle reads `android/version.properties` and signs with the
file the paths in `android/keystore.properties` name.

The launcher icon and the launch splash screen are generated, never
hand-edited. `assets/icon-background.png` is the flat plate,
`assets/icon-foreground.png` is the barcode art with transparent margins and
`assets/icon-only.png` is the two combined for older launchers.

`bun run android:assets` also builds the launch splash from those two assets:
it writes the barcode art once, at a fixed size, and copies the plate colour
into the Android launch theme. `drawable/splash_background.xml` draws the
colour with the art centred on it, so a tall screen never stretches the art,
and `drawable-xxxhdpi/splash_icon.png` puts the same art at the same size in
the circle that Android 12 uses for its system splash. Android 11 and older
show that same drawable as the window background, before the activity and
while it starts, so they show the same art at the same size too. The WebView
has no background, so the art stays up until the page paints. Edit the icon
assets, run it once, and the icon, both splashes and the splash colour follow.

## Run it

```sh
bun install
bun run dev        # http://localhost:3000
bun run typecheck
bun run build      # dist/client (assets) + dist/tally/index.js (Worker)
```

For the phone build, `bun run android:sync` rebuilds the web assets and copies
them into the Android project without invoking Gradle.

## Where things live

- `android/app/src/main/java/com/tally/store/FolderSavePlugin.java` — the phone's
  folder picker, used when the Documents folder is blocked. A build made with
  `VITE_TALLY_TEST=1` (`VITE_TALLY_TEST=1 bun run android:sync`) adds two buttons
  in Settings that force a failed save, so the failure paths can be checked on a
  phone. A normal build leaves them out.
- `src/lib/types.ts` — item, sale, payment, settings and cart shapes.
- `src/lib/utang.ts` — the utang book: one balance per name, taken from the
  utang sales minus the payments, so a half payment needs no new record and a
  payment never rewrites an old sale.
- `src/lib/pin.ts` — the PIN lock: a salted hash kept in its own key, apart
  from the shop data, so a backup never carries it. It is a simple lock for a
  shop phone, not strong security.
- `src/lib/days.ts` — days of stock left: each item's sales over the last two
  weeks, packs counted as their pieces, divided by the days the shop has
  traded, then the stock on hand divided by that rate.
- `src/lib/storage.ts` — the files on the phone: one shop file, one file per
  month of sales, the spare copy behind each, the JSON backup pair and the
  month-file archive.
- `src/lib/save-file.ts` — writes a text file where the user can find it: the
  phone's Documents folder with a size check, the folder the user picks when the
  phone blocks that one, or a browser download. It never leaves a quiet copy
  that the Files app cannot show. It also sends a file to the share sheet.
- `android/app/src/main/java/com/tally/store/ShareFilePlugin.java` — writes a
  backup to the app's cache and opens Android's share sheet with a temporary
  read grant for that one file, so no storage permission is needed.
- `src/lib/auto-backup.ts` — writes `tally-auto-backup.json` to the phone by
  itself, right after a sale, when the app leaves the screen, and at least every
  ten minutes, plus one daily copy kept for seven days. It never opens the picker: the file goes to the Documents folder
  or the folder already picked. After a failed save it waits ten minutes, but a
  manual backup that lands in a picked folder wakes it at once.
- `src/lib/store.tsx` — the React store built on those files: validation (unique
  barcodes, 2,000-item cap), checkout, stock receipts, undo, archive,
  demo-data removal.
- `src/lib/format.ts` — money formatting, period maths (`day`/`month`/`year`)
  and `summarize()`, which every report figure comes from.
- `src/lib/csv.ts` — CSV parsing and column matching for the item import.
- `src/lib/tax.ts` — the tax summary: one year of sales and money out split into
  quarters, the CSV text for the export with the shop's name, owner, TIN and
  address, which months of the year are kept off the phone, items that sold
  with no cost price, and the fill-in of typed cost prices into those sales.
- `src/lib/demo.ts` — the sample catalogue and a deterministic year of sales.
- `src/app/Scanner.tsx` — the camera overlay (native BarcodeDetector where
  available, ZXing otherwise).
- `src/app/*View.tsx` — the five screens; `src/app/ItemSheet.tsx` adds and
  edits items, `src/app/ReceiveSheet.tsx` receives a delivery, and
  `src/app/ImportSheet.tsx` loads a CSV. `src/app/ChargeSheet.tsx` takes the
  cash and shows the change, or takes the name of the person who owes it.
- `src/worker/index.ts` — the Worker in front of the static app (health check
  only; sales never leave the device).
