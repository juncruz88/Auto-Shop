#!/usr/bin/env node
/**
 * Checks the page committed inside the Coopbook APK is the page
 * downloads/coopbook.html holds now. build:apk:coopbook copies that file into
 * assets/index.html before packaging, but the APK is never rebuilt in CI, so
 * rebuilding the page without repackaging the APK leaves the installed app
 * serving the older page: its own offline copy, not the site's. Nothing else
 * compares the binary with the page it was built from.
 *
 * The APK is a zip, so its assets/index.html is read directly — stored or
 * deflated — with no Android tools or unzip binary needed.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { zipEntry } from './apk-manifest.mjs';

/** The page the build copies into the APK. */
export const PAGE = 'downloads/coopbook.html';

/** Where the build writes the APK, and the copy the deployed site serves. */
export const APK_FILES = ['downloads/coopbook.apk', 'apps/coopbook/downloads/coopbook.apk'];

/** The asset build:apk:coopbook writes the page to inside the APK. */
export const ENTRY = 'assets/index.html';

/** The page bytes embedded in one APK. */
export function embeddedPage(apk) {
  return zipEntry(apk, ENTRY);
}

/**
 * What is wrong with one APK's embedded page, or null when it matches. `apk` is
 * the file's bytes and `page` is what PAGE holds.
 */
export function compare(file, apk, page) {
  let embedded;
  try {
    embedded = embeddedPage(apk);
  } catch (error) {
    return `${file} cannot be unpacked: ${error.message}. Rebuild it with npm run build:apk:coopbook.`;
  }

  if (embedded.equals(page)) return null;
  return (
    `${file} embeds a different page: ${ENTRY} inside it is ${embedded.length} bytes, but ${PAGE} is ` +
    `${page.length} bytes. Rebuild it with npm run build:apk:coopbook (signed with COOPBOOK_KEYSTORE), ` +
    'then run npm run stage:coopbook-downloads and commit both copies.'
  );
}

async function main() {
  const page = await readFile(path.join(process.cwd(), PAGE)).catch(() => null);
  if (page === null) {
    console.error(
      `::error::Missing ${PAGE}, so there is no page to compare an APK against. Run npm run build:coopbook-html.`,
    );
    process.exitCode = 1;
    return;
  }

  let checked = 0;
  let failed = false;

  for (const file of APK_FILES) {
    const apk = await readFile(path.join(process.cwd(), file)).catch(() => null);
    if (apk === null) continue;
    checked += 1;

    const problem = compare(file, apk, page);
    if (problem === null) {
      console.log(`OK ${file} embeds the page ${PAGE} holds now`);
      continue;
    }

    failed = true;
    console.error(`::error::${problem}`);
  }

  if (checked === 0) console.log('No Coopbook APK is tracked, so there is nothing to check.');
  if (failed) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main();
}
