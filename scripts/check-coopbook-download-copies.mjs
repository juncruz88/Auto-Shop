#!/usr/bin/env node
/**
 * Checks the two copies of each built Coopbook download are byte-identical.
 * downloads/ is what the build writes; apps/coopbook/downloads/ is the copy
 * stage:coopbook-downloads hands out from the deployed site. Staging is a
 * separate command, so a rebuild that was never staged leaves the site serving
 * the older APK or page while the build output is current, and one copy can
 * drift from the other without anything noticing: check:coopbook-single-file
 * rebuilds the page, but the APK is not rebuilt in CI, so only a direct
 * comparison catches a stale APK copy.
 *
 * A product missing from both places is fine — staging deliberately withholds
 * the APK when the build was not release-signed — but a copy with no
 * counterpart is the drift this looks for.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** The built products staging copies into the site. */
export const COPIES = ['coopbook.apk', 'coopbook.html'];

/** Where the build writes them, and the copy the deployed site serves. */
export const BUILT = 'downloads';
export const STAGED = 'apps/coopbook/downloads';

/**
 * What is wrong with one product's two copies, or null when they agree.
 * `built` and `staged` are the file bytes, or null when that copy is absent.
 */
export function compare(name, built, staged) {
  const file = `${BUILT}/${name}`;
  const copy = `${STAGED}/${name}`;
  if (built === null && staged === null) return null;
  if (built === null) {
    return `${copy} has no ${file} to match. Rebuild it, then run npm run stage:coopbook-downloads.`;
  }
  if (staged === null) {
    return `${file} was never staged: ${copy} is missing. Run npm run stage:coopbook-downloads.`;
  }
  if (built.equals(staged)) return null;
  return (
    `${copy} is not byte-identical to ${file} (${staged.length} bytes staged, ${built.length} bytes built). ` +
    'Run npm run stage:coopbook-downloads so the site hands out the built copy.'
  );
}

async function main() {
  let failed = false;

  for (const name of COPIES) {
    const built = await readFile(path.join(process.cwd(), BUILT, name)).catch(() => null);
    const staged = await readFile(path.join(process.cwd(), STAGED, name)).catch(() => null);

    if (built === null && staged === null) {
      console.log(`SKIP ${name} is not built, so there are no copies to compare`);
      continue;
    }

    const problem = compare(name, built, staged);
    if (problem === null) {
      console.log(`OK ${BUILT}/${name} and ${STAGED}/${name} are identical`);
      continue;
    }

    failed = true;
    console.error(`::error::${problem}`);
  }

  if (failed) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main();
}
