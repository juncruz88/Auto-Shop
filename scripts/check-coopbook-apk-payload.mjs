#!/usr/bin/env node
/**
 * Checks the payload assets committed inside the Coopbook APK are the files
 * their sources hold now: the page downloads/coopbook.html and the download
 * hook android-apk-coopbook/assets/download-hook.js. build:apk:coopbook copies
 * both into assets/ before packaging, but the APK is never rebuilt in CI, so
 * changing either source without repackaging the APK leaves the installed app
 * serving the older copy. Nothing else compares the binary with what it was
 * built from.
 *
 * The APK is a zip, so its assets are read directly — stored or deflated — with
 * no Android tools or unzip binary needed.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { zipEntry } from './apk-manifest.mjs';

/** The page the build copies into the APK. */
export const PAGE = 'downloads/coopbook.html';

/** The download hook the build copies into the APK. */
export const HOOK = 'android-apk-coopbook/assets/download-hook.js';

/** Each asset in the APK, and the source file the build copies it from. */
export const PAYLOADS = [
  { source: PAGE, entry: 'assets/index.html' },
  { source: HOOK, entry: 'assets/download-hook.js' },
];

/** Where the build writes the APK, and the copy the deployed site serves. */
export const APK_FILES = ['downloads/coopbook.apk', 'apps/coopbook/downloads/coopbook.apk'];

/** The asset bytes embedded in one APK. */
export function embeddedAsset(apk, entry) {
  return zipEntry(apk, entry);
}

/**
 * What is wrong with one APK's embedded payload assets, or an empty list when
 * each matches its source. `apk` is the file's bytes and `sources` maps each
 * payload's source path to the bytes that file holds.
 */
export function compare(file, apk, sources) {
  const problems = [];
  for (const { source, entry } of PAYLOADS) {
    const wanted = sources[source];
    let embedded;
    try {
      embedded = embeddedAsset(apk, entry);
    } catch (error) {
      problems.push(
        `${file} cannot be unpacked: ${error.message}. Rebuild it with npm run build:apk:coopbook.`,
      );
      return problems;
    }

    if (embedded.equals(wanted)) continue;
    problems.push(
      `${file} embeds a different ${entry}: ${entry} inside it is ${embedded.length} bytes, but ` +
        `${source} is ${wanted.length} bytes. Rebuild it with npm run build:apk:coopbook ` +
        '(signed with COOPBOOK_KEYSTORE), then run npm run stage:coopbook-downloads and commit both copies.',
    );
  }
  return problems;
}

async function main() {
  const sources = {};
  for (const { source, entry } of PAYLOADS) {
    const bytes = await readFile(path.join(process.cwd(), source)).catch(() => null);
    if (bytes === null) {
      console.error(
        `::error::Missing ${source}, so there is no ${entry} to compare an APK against. ` +
          (source === PAGE ? 'Run npm run build:coopbook-html.' : 'Restore it from git.'),
      );
      process.exitCode = 1;
      return;
    }
    sources[source] = bytes;
  }

  let checked = 0;
  let failed = false;

  for (const file of APK_FILES) {
    const apk = await readFile(path.join(process.cwd(), file)).catch(() => null);
    if (apk === null) continue;
    checked += 1;

    const problems = compare(file, apk, sources);
    if (problems.length === 0) {
      console.log(
        `OK ${file} embeds ${PAYLOADS.map((payload) => payload.entry).join(' and ')} as their sources hold them`,
      );
      continue;
    }

    failed = true;
    for (const problem of problems) console.error(`::error::${problem}`);
  }

  if (checked === 0) console.log('No Coopbook APK is tracked, so there is nothing to check.');
  if (failed) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main();
}
