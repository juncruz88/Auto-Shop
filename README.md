# Ridgeline Auto Service — Shop Manager

[![Build](https://github.com/juncruz88/Auto-Shop/actions/workflows/build.yml/badge.svg?branch=freebuff/2b6636b98173a1c1fcbed5e1)](https://github.com/juncruz88/Auto-Shop/actions/workflows/build.yml)

A single-page shop manager for auto repair and vulcanizing (tire repair) shops, covering service orders, customers, tire and parts inventory, scheduling, and backups. It runs as a normal web app, a standalone HTML file, an iPhone/iPad home-screen app, or an Android APK.

## Install

Requires Node.js 18 or newer (CI uses Node 22).

```bash
npm ci
npm run dev
```

Open the local URL printed by Vite.

## Web build

```bash
npm run build
```

Runs the TypeScript check (`tsc --noEmit`) and produces the deployable site in `dist/`.

## Deploying the live site

```bash
npm run deploy:sites    # rebuild dist from source, verify it, stamp dist/version.json
npm run deploy:verify   # fail if either live environment is not serving that build
npm run deploy:coopbook:verify   # after deploying Coopbook: both live checks
```

`deploy:sites` runs the TypeScript check and Vite build, confirms the HTML, hashed assets, manifest, service worker and icons are all present, stamps the commit into the `app-build` meta tag of `index.html`, then records a build ID and commit in `dist/version.json`. It reads the site ID and both environment URLs from the tracked `sites.config.json`, so a fresh clone deploys to the same site. Deploy that `dist/` to the preview and production Sites environments. `deploy:verify` fetches `/version.json` and the page's `app-build` meta from both URLs, and downloads `/downloads/ridgeline-auto-shop.apk` and `.html` to compare their SHA-256 against the tracked files. It fails on a stale build ID, a live commit label that does not match the local build, a local build made from a commit other than HEAD, or any download checksum mismatch — which is how drift between the live sites and the pushed source is caught. Every one of those reads goes through `scripts/live-fetch.mjs`, so a dropped connection, a 5xx, a 408 or a 429 is retried three times a second apart and an attempt is abandoned after ten seconds, rather than leaving the scheduled run hanging on a stalled connection. The upload step itself needs Sites access and is not available from a shell inside the workspace.

Coopbook is a separate site, so its deploy is verified separately: right after deploying it, run `npm run deploy:coopbook:verify`. That runs `check:coopbook-deploy` and then `check:coopbook-offline` against the deployed site and fails if either one does, so a stale deploy and a broken offline shell are both reported instead of the first hiding the second. The daily `Live sites` workflow runs the same two checks, but only at 06:17, so a bad deploy caught there can already have been live for most of a day.

## Single-file build

```bash
npm run build:single
```

Inlines the JavaScript and CSS into `downloads/ridgeline-auto-shop.html`, a self-contained file that can be opened directly or shared.

## Tests

```bash
npm test
```

Runs the backup-normalisation, startup-recovery, local-backup, Coopbook date-guard and release-tag parser tests with Vitest. The same command runs in CI before either build job. Vitest runs every test except the Playwright browser specs under `tests/browser`.

### Browser scanner smoke test

```bash
npx playwright install chromium
npm run test:browser
```

Runs the scanner against a synthetic camera. The test paints a QR code for the `WB-22` inventory item onto a canvas, exposes it through a stubbed `getUserMedia`, and waits for the real ZXing decode path to open the matching part and show the `WB-22` SKU. A second test decodes a code with no matching part and checks the no-match message. No physical camera is needed. A CI job installs Chromium and runs this test on every pull request. The job caches the downloaded browser and only reinstalls it when the Playwright version or the lockfile changes. Playwright starts Vite directly on port 4173 in CI; locally it reuses a server already running there. On Linux, run `npx playwright install-deps chromium` if Chromium's shared libraries are missing.

### Coopbook offline reload test

```bash
npx playwright install chromium
npm run test:coopbook-offline
```

Adds a batch and a record, waits for the service worker to control the page, then turns the network off and reloads: the shell and the records must still be there, which is what a farmer with no signal sees. The test serves `apps/coopbook` on port 4174 with `scripts/serve-coopbook.mjs`, because the app is plain static files that Vite's server does not serve. A CI job installs Chromium and runs this test on every pull request and on every push to the default branch, so a merge is covered without waiting for the next pull request. It installs the browser on every run instead of restoring a cache: restoring it (6 seconds) and then installing its uncacheable system libraries (20 seconds) cost at least as much as the single install step it replaced, which dominates the job's time either way. The daily live-site check runs `npm run check:coopbook-deploy` and `npm run check:coopbook-offline` against the deployed site, because Coopbook is a separate site with its own worker and `deploy:verify` never looks at it; run the same pair right after each deploy with `npm run deploy:coopbook:verify`, so a stale shell is caught at the deploy instead of the next morning. The first takes its file list from `sw.js`'s own `SHELL` list plus `sw.js` itself, which the worker can never cache, plus the three files staging hands out (`/downloads/SHA256SUMS`, `coopbook.apk` and `coopbook.html`), hashes those files at HEAD into a build ID, fetches the same files from the live site, and names the ones that are behind, so a deploy from an older commit — or one that left a stale checksum manifest live — fails instead of passing. Both live checks fetch through `scripts/live-fetch.mjs`, which holds the shared rules: one cache-busted `no-store` fetch (`fetchOnce`) that is abandoned after ten seconds, so a stalled connection cannot hang the scheduled run, and the statuses worth another try — a network error, a 5xx, a 408 or a 429 (`transientStatus`). Each check then has exactly one retry policy on top and never a retry inside a retry: the deploy check retries three times a second apart and reports a 404 at once, because for a settled deploy a missing file is a real failure, while the offline check drives its own six-attempt loop over `fetchOnce` — one request per file per attempt, so a site that is genuinely down costs at most 12 requests rather than 36 — and it treats a 404 as worth waiting for, because a deploy that has just been replaced answers that until it lands. A status waiting cannot fix, such as a 403 or a 410, is reported on the first attempt, and the last outcome says whether the site could not be read or answered with a stale shell. Both Coopbook steps run even when the Ridgeline comparison failed. Five checks run in the Tests job: `npm run check:coopbook-apk` reads the signer certificate out of both tracked APKs (the JAR signature the minSdk-23 build always carries) and fails when either was signed with a key other than the release key, which is the one mistake a later release build can never fix on a phone that installed it; `npm run check:coopbook-apk-version` reads versionName and versionCode from the same compiled manifests and fails when either disagrees with the newest entry in `apps/coopbook/RELEASE-NOTES.md`, which is what a farmer reads before installing, because the build takes both values from the environment and staging copies whatever APK it finds, and it also reads every entry in those notes and fails when a release's code is not higher than the one before it, so a reused or lowered code cannot ship an APK that a phone refuses to install over the previous build; `npm run check:coopbook-single-file` rebuilds the single file with the builder `build:coopbook-html` writes from and fails when `downloads/coopbook.html` or its staged copy is not what that build produces; `npm run check:coopbook-download-copies` compares the two copies of each download byte for byte and fails when one is missing or stale, which is the only check that would notice an APK rebuilt but never staged; `npm run check:coopbook-sha256sums` re-hashes each staged download and fails when the staged `SHA256SUMS` lists a digest that no longer matches, names a file that is not handed out, or leaves a staged download without a checksum, since the manifest is what a download is checked against and it is written separately from the files. Playwright starts the server itself in CI; locally it reuses a server already running on 4174. Run those five offline guards in one command with `npm run check:coopbook`, which runs them in the Tests job's order and stops at the first failure, and a test fails when the two lists drift apart.

## End-of-day cash-up

The **Cash-up** tab counts the drawer and closes the trading day. Enter the cash you counted; the page compares it with the expected cash for that date and shows the GCash, Maya and bank totals from the day's receipts (and refunds). A difference needs a note before the day can be locked, which keeps the reason next to the number. Locking stores the expected totals as they were at that moment, so the cash-up always matches what was counted.

A closed day is frozen: receipts and refunds dated that day cannot be added, edited or deleted, and a work order holding money from that day cannot be deleted until the day is reopened. Reopening asks for the word `REOPEN` and releases the lock, but keeps the count, variance and note on record. Locking the day again adds a fresh count beside the earlier ones, so the history still shows what was originally counted.

## Day close-out message

After a day is locked, the **Closed day** card has a **Share close-out** button. The phone's share
sheet sends a short message with the day's total collected, its cash, GCash, Maya and bank totals,
the counted cash, the difference and any note. Send it to Viber, Messenger, SMS or any app that
shares. When the phone cannot share, the app copies the message and says so, ready to paste.

## Invoice and receipt

Open a saved work order and tap **Invoice / receipt**. It shows the shop name, address and phone
from Settings, the customer and vehicle, every labor and part line, the totals, the payments and the
balance. A work order that is paid in full reads as a receipt.

**Print / Save as PDF** sends the page to the phone's print dialog, where the same dialog can save a
PDF instead of printing. **Share** sends the amounts as text to Viber, Messages or any app that
shares. The Android app prints through the system print service, which Android 6 or newer has.

## Message the customer

Open a saved work order and tap **Message customer**. The phone's share sheet sends a short message
with the shop name, the work order number, the vehicle and the amount due. Send it to Viber,
Messenger, SMS or any app that shares. When the phone cannot share, the app copies the message and
says so, ready to paste.

## Service due

The app uses the car's mileage to say when the next service is due. It counts to the next 5,000 km
mark. Open a work order or a customer's **Edit** screen and look under the mileage field. It shows
the mark and the distance left, for example **Next service at 80,000 km — 1,580 km to go**.

In the last 500 km it says **Service due soon**, and on the mark it says **Service due now**.

The app reads the highest mileage on file for the car: the mileage on the customer's vehicle, or the
mileage in on any work order for that car, whichever is higher. It shows nothing when the car has no
mileage yet.

## Quick sale

For a walk-in customer, open **Work orders** and tap **Quick sale**. Type the service and its
amount, choose Cash, GCash, Maya or Bank transfer, and add a reference if you have one. The shop
tax rate is added to the amount unless you tick **Tax exempt**. The screen shows the tax and the
total to collect.

Tap **Save quick sale**. The app saves a completed work order under the customer name
**Walk-in**, with one labor line for the service, and records a payment for the full total on that
day. Every quick sale shares the same Walk-in customer and Walk-in vehicle, so the customer list
stays short. Open the work order to print or share the receipt.

A quick sale uses today's date. When today is closed in Cash-up, the screen asks you to reopen
today first.

## Estimates to follow up

The **Work orders** page opens with the quotes that still wait for the customer's yes. The longest
wait comes first. Each row shows the customer, the vehicle, the quoted amount and the days waited, for
example **9 days**. Tap a row to open the work order, then tap **Message customer** to ask for the yes.

After you ask the customer, tap **Yes**, **No** or **No answer** under the quote. One tap saves the
answer and today's date. The same buttons are in the work order. The quote shows its last ask, for
example **Asked today: No answer**, so the shop does not chase it twice.

The card shows last answers and how many quotes said no or did not answer. The card shows five
quotes at most. When more are waiting, tap **See all estimates** to list them.

## Comebacks

When a customer comes back about work that is already finished, open the work order and tap
**Log comeback**. Type what came back, then tap **Save comeback**. The work order keeps the note
and the day it was logged. Tap **Edit comeback** to change the note, or **Remove comeback** to
erase it.

**Work orders** shows a **Comebacks** card whenever a comeback is logged. The newest comes first.
Each row shows the work order, the customer, the vehicle, the note and the days since the work
order was completed, for example **Returned 13 days after completion**. Tap the row to open the
work order.

Only a completed work order can carry a comeback. Moving it to another status removes the
comeback.

## Photos on work orders

Open a saved work order and look under **Photos**. Tap **Add photo** to take a photo with the
phone camera or choose one from the gallery. Each work order holds up to 6 photos. The app makes
each photo smaller before it saves it, so the phone keeps more of them.

Tap a photo to see it full size. Tap **Remove photo** in that view, or the small × on the photo,
to erase it. Photos stay on the work order and travel with a backup file. They do not appear on
the invoice, receipt or technician card.

**Work orders** shows how many photos each work order holds.

## Two phones on one shop

Use the shop on two phones by moving a backup file between them. On the other phone, open
**Shop settings** and tap **Download backup**. Send that file to this phone, then open
**Shop settings** → **Backup & restore** and tap **Add work from another phone**.

The app adds the customers, vehicles, work orders, payments, credit moves, shop expenses,
reminders, catalog items, appointments and photos that this phone does not have. Records this phone already has stay as
they are. A new work order whose number is already in use takes the next free number. Shop
settings, closed days and the stock of parts already here stay as they are on this phone.
Payments dated on a closed day are left out. So are credit moves from a work order this phone
already has, and credit moves dated on a closed day. The app says so before you add the work. A
safety snapshot is saved first.

## Cost and profit

Each catalog item carries an optional **Cost**: what the shop paid for one unit. A work order line
copies that cost when you add it, and you can change or clear the cost on the line itself. Leave the
cost blank when you do not know it.

A work order shows **what this work order earns** under its labor and parts lines: the billed amount
without tax, minus the cost of the lines. No cost figure appears on the invoice or the receipt the
customer gets.

**Collections** shows a **Profit after expenses** card for this week, this month and all time.
Profit is the billed amount without tax, minus the cost of the lines and the shop expenses, on work
orders that are completed. A line with no cost counts as no cost, so the card names how many such
lines there are.

A work order completed before the app saved a completion date counts from the last day it took money,
or from the day it opened. The card says how many work orders it dated that way.

## Shop expenses

**Collections** shows a **Shop expenses** card for the costs of running the shop: rent, utilities,
wages, shop supplies and other costs. Tap **Add expense**, type what the shop paid for and the
amount, choose a category and the day, then tap **Save expense**. Tap **Delete** on a row to remove
it.

The **Profit after expenses** card takes these expenses off the profit for the week, the month and
all time. Expenses count only in the profit report. Cash-up totals use the day's receipts and
refunds.

Expenses travel with a backup file and with **Add work from another phone**.

## Parts cost and margin

The **Inventory** page shows each part's cost and margin under its price, for example
**Cost ₱80.00** and **Margin ₱170.00 (68%)**. The margin is the price less the cost, and the percent
is the margin as a whole-number share of the price. A part with no cost shows **No cost recorded**.

Open a part to edit it, and the margin changes as you type the price and cost.

## Receive stock

Open **Inventory** and tap **Receive stock** on a part. Type how many units arrived, the unit
cost you paid and the supplier, then tap **Save stock**.

The app adds the quantity to the stock and sets the part's **Cost** to the unit cost. The part's
margin changes with the new cost. A work order already written up keeps the cost on its own lines.
Leave the unit cost blank to keep the cost on the part.

The app keeps the supplier on the part, so the next delivery starts with it filled in. The stock,
cost and supplier stay with the part in a backup file.

## Sales and tax by month

**Collections** shows a **Sales and tax** card for one month at a time. Pick a month, or tap
**This month**. The card shows the sales before tax, the tax collected and the total with tax.

Sales are labor and parts after any senior or PWD discount, without tax. Tax uses each work
order's own rate, and a tax-exempt work order adds no tax. Work orders count by the day they were
completed, the same as the profit report. A work order with no completion date counts from the
last day it took money, or from the day it opened.

## Monthly sales file

In the **Sales and tax** card, pick a month and tap **Download CSV**. The app saves a CSV file
named for the shop and month, for example `ridgeline-auto-service-sales-2026-12.csv`. Open it
in Excel, Google Sheets or another spreadsheet app, or send it to your accountant.

The file has one row for each completed work order in the month: work order number, date,
customer, sales before tax, discount, tax and total. Sales are labor and parts after any
discount, without tax. The date is the day the work order was completed. An older work order
with no completion date counts from the last day it took money, or from the day it opened.

In the Android app, the file picker asks where to keep the file. The JSON backup stays the
file for restoring the shop.

## BIR tax filing

**Collections** shows a **BIR tax filing** card. Pick any month in the quarter, then choose the
shop's BIR tax type: **VAT-registered**, **Non-VAT, 3% percentage tax** or **Non-VAT, 8% income
tax**. The card shows the figures for that quarter and the forms to file.

For a VAT-registered shop, the card shows **VATable sales**, **Exempt sales** and **Output tax**,
and lists **2550Q**. Output tax is before input tax and credits. For a 3% percentage tax shop, it
shows sales after discounts and a 3% estimate, and lists **2551Q**. For the 8% income tax option,
it shows sales and lists **1701Q**, or the annual return for Q4. The card also lists the income tax
return and the withholding forms that may apply. Check each form and due date with your accountant.

Tap **Download BIR sales journal** to save a CSV file for the quarter. The file has one row for each
completed work order, with the BIR Sales Journal columns: Date, Customer's TIN, Customer's Name,
Address, Description, Reference/Document No., Amount, Discount, VAT Amount (Output Tax) and Net
Sales. Amount is before discount and VAT. Net Sales is after discount and before VAT. Customer TIN
comes from the **TIN (optional)** field on the customer record. It is blank when the customer has
no TIN. Add a TIN for business buyers before you file.

The BIR card helps you prepare figures for your accountant. It is not an official BIR e-filing,
DAT file or invoice format. For VAT, set the shop tax rate to 12%. For a non-VAT shop, set it to
0% if you do not add tax to invoices. Check the figures with your accountant before you file.

## Repeat a work order

Open a saved work order and tap **Repeat work order**. The app opens a new work order for the same
customer and vehicle, with the same labor and parts lines and their prices and costs. The new work
order starts as an estimate with the next work order number, tomorrow's promised date, the
vehicle's saved mileage and the shop tax rate. Check the lines, then tap **Create work order**.

The new work order has no notes, technician, discount or tax exemption from the old one. The old
work order keeps its own tax rate, payments, discount and history.

## Technician job card

Open a saved work order and tap **Technician card**. The card shows the work order number, status,
promised date, customer, vehicle, plate, mileage in, technician, notes and each labor and parts
line with its quantity. It shows no prices, costs, totals, tax or payments.

**Share** sends the card as text to Viber, Messages or any app that shares. **Print / Save as
PDF** sends the card to the phone's print dialog. The Android app prints through the system print
service, which Android 6 or newer has.

## Senior and PWD discount

A work order can carry a **Senior citizen** or **PWD** discount. Choose the kind in the **Discount**
row, then type the percent. It starts at 20%. The discount comes off labor and parts, and tax is
added after it. The invoice and the receipt show the discount by name and amount. Tick **Tax
exempt** as well for a VAT-exempt sale. The profit report counts the money after the discount.

## Reminders

The **Overview** page shows a **Reminders** card. Tap **Add reminder**, choose the customer and
the vehicle (or **All vehicles**), pick the day and type what to do, for example **Call about
next oil change**. Tap **Save reminder**.

Open reminders show on **Overview**, with the most overdue first. Each row shows the customer,
the vehicle, the due day and a badge such as **Overdue by 2 days**, **Today** or **In 5 days**.
Tap **Done** to clear a reminder, or **Delete** to remove it. When you delete a customer or a
vehicle, its reminders are removed too. Reminders travel with a backup file
and with **Add work from another phone**.

## Customer and vehicle history

Open **Customers** and tap **History** on a customer. The history shows how many work orders
the customer has, the total billed for completed work, the last visit, and each vehicle with its
own work orders. Each work order row shows the services, the day, the status and the total.

Tap a work order row to open that work order. A finished work order counts by the day it was
completed. One with no completion day counts from the last day it took money, or the day it
opened, the same as the profit report.

## Who owes money

**Collections** lists each customer with money due, the total, and how many days it has been owed.
The oldest debt comes first. The age counts from the day the work order was finished, or from the
day it opened when it is still open. A part payment does not reset the age.

Each row shows the numbers of the work orders that owe money. Tap a number to open that work order.
From there you can record a payment or check the work.

Each row has a **Message customer** button. The phone's share sheet sends a short message with
the shop name, the customer name, every unpaid work order number and the total due. Send it to
Viber, Messenger, SMS or any app that shares. When the phone cannot share, the app copies the
message and says so, ready to paste.

## Credit to use or refund

**Collections** also lists each work order that holds credit, the customer, and the amount. The
credit is money the customer paid over the work order total. The largest credit comes first. Tap
the work order number to open the work order. From there you can use the credit on another work
order, or refund it. The credit total is not cash, so Cash-up does not count it.

## Refunds paid out

**Collections** also lists each refund, newest first, with the customer and the amount. Tap the
work order number to open the work order that held the credit, and check the refund. The card shows
the method, the reference and the day of each refund. A refund comes off the Cash-up total for its
day.

## Storage full

The shop saves its data on the phone. When the phone storage is full, or the phone does not let
the app save, a warning shows at the top of every page. It says that new changes are not saved on
this phone.

Tap **Open settings**, then tap **Download backup** to keep a copy of the shop in a file. Remove
some photos or old records to free space. The warning goes away when the phone saves the shop
again.

## Automatic backups

On Android, every automatic snapshot is also written to `Downloads/Ridgeline Auto Shop` and the newest 10 are kept. These files are outside the app's private data, so they remain after clearing the app's storage; the Settings page lists them for restore. Android 10 and newer uses MediaStore and needs no storage permission. Android 6–9 asks for the legacy storage permission the first time it saves to shared Downloads and falls back to IndexedDB if permission is denied.

Settings → **Extra backup folder** can also copy each new snapshot to a folder chosen through Android's system picker. That folder can be on a USB SSD, an SD card, or a Google Drive account. The app keeps access across launches with a persisted URI permission. A Google Drive folder needs a connection while the snapshot is written; the provider syncs it afterward. Removing the folder stops future copies and leaves existing files in place. This option is Android-only: browsers cannot keep a Google Drive folder without a separate sign-in integration.

Restores and demo resets save a safety snapshot first. If that snapshot cannot be written, the replacement is stopped and the current shop is left untouched. If the saved shop data itself cannot be read when the app starts, the app checks local snapshots from newest to oldest and restores the newest readable state, showing a notice instead of silently opening the demo shop.

On the web the app uses IndexedDB. Clearing all site data removes IndexedDB, so export a JSON backup before clearing browser data.

## iPhone and iPad

Open the deployed site (or `downloads/ridgeline-auto-shop.html`) in Safari, tap **Share**, then **Add to Home Screen**. The app then opens full screen from the home screen, keeps working offline, and stores shop data on the device. iOS has no sideloadable build: Apple allows native installs only through the App Store or an Apple Developer account, so the home-screen app is the iOS install path.

## Android APK

Prerequisites:

- JDK 17
- Android SDK with build-tools `34.0.0` and platform `android-34`
- `zip` on the `PATH`

The build script expects `JAVA_HOME` and `ANDROID_HOME` at `~/tools/jdk` and `~/tools/android-sdk` by default; set them to your own paths if needed.

```bash
npm run build:apk
```

This rebuilds the single-file HTML, then writes `downloads/ridgeline-auto-shop.apk`. Set `VERSION_NAME` (for example `1.2.3`) and `VERSION_CODE` (a positive integer) to override the defaults of `1.0` and `1`; CI sets both from the release tag. It is signed with the checked-in `android-apk/debug.keystore` (alias `androiddebugkey`, password `android`), so every build shares the same signature and later builds can install over earlier ones. The key is for sideloading only, not store distribution.

The first build using this fixed key must be installed after uninstalling any earlier build signed with a different debug key. Uninstalling clears the app's local data, so export a backup first. After that one-time uninstall, future builds update in place.

## CI

The Build workflow in `.github/workflows/build.yml` runs on every push with a test job and two independent build jobs:

- **Tests** — `npm ci` and `npm test`; both build jobs wait for it to pass.
- **Web and single-file build** — `npm ci`, `npm run build`, and `npm run build:single`.
- **Android APK** — installs JDK 17, Android SDK build-tools 34.0.0 and platform android-34, runs `npm run build:apk`, checks the APK version against the release tag, and uploads the APK and single-file HTML as the `ridgeline-auto-shop-android` artifact. The Android SDK is cached between runs; the APK is debug-signed.

Pushing a semver tag such as `v1.2.3` builds the APK with version name `1.2.3` and a version code derived from the tag, then publishes a GitHub Release with the signed APK, the single-file HTML, `SHA256SUMS`, and `INSTALL.md` attached. Release assets can be downloaded without a GitHub login and do not expire. A tag whose annotation names Coopbook (`Coopbook 1.0.4`) is skipped by this pipeline and published from the Coopbook branch, because the tagged tree no longer says which app a tag releases. The annotation must also name the tag's own version: only `Ridgeline Auto Shop 1.0.17` publishes `v1.0.17`, while a stale version, an annotation naming neither app, or extra text after the version is treated as a typo and fails the tag checks job instead of publishing anything. Both tag readers refuse a lightweight tag, because git would answer with the commit's message rather than an annotation, so such a tag can never publish Ridgeline files either. A Coopbook tag is checked against the tagged tree by `npm run check:coopbook-tag v1.0.4` (the `Tag release checks` job runs it on every tag push): it fails unless the annotation reads exactly `Coopbook 1.0.4`, both tracked APKs carry 1.0.4 (1000004), and the newest release notes announce that same version, so a tag cut before the APK was rebuilt cannot ship the previous build under the new version.
