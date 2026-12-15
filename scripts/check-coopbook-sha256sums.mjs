#!/usr/bin/env node
/**
 * Checks the staged SHA256SUMS matches the downloads beside it. The site hands
 * out /downloads/SHA256SUMS so someone can check what they downloaded, and
 * stage:coopbook-downloads writes it from the same bytes it copies — but the
 * manifest and the files are separate writes, so a hand-edited download, a
 * rebuild that replaced one file without restaging, or a half-finished staging
 * run leaves a sheet whose digests no longer describe what is served.
 *
 * It is also the only place that would notice a download staged without a
 * checksum, or a stale checksum left behind for an APK that staging withheld.
 */
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** Where staging puts the manifest and the files it describes. */
export const STAGED = 'apps/coopbook/downloads';
export const MANIFEST = 'SHA256SUMS';

/** The downloads the site hands out, and so the only names the manifest may list. */
export const PRODUCTS = ['coopbook.apk', 'coopbook.html'];

/** What `sha256sum` writes: the hex digest, two spaces, then the file name. */
const LINE = /^([0-9a-f]{64}) {2}(\S+)$/;

export function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

/**
 * Every way the manifest disagrees with the staged files, as a list of
 * sentences. `manifest` is the file's text, or null when it is absent; `files`
 * maps each product name to its bytes, or null when that download is not
 * staged (staging withholds the APK when the build was not release-signed).
 */
export function sumsProblems({ manifest, files }) {
  if (manifest === null) {
    return ['the staged manifest is missing, so nothing describes the downloads'];
  }

  const problems = [];
  const listed = new Map();

  manifest.split('\n').forEach((line, index) => {
    if (line.trim() === '') return;
    const match = LINE.exec(line);
    if (!match) {
      problems.push(`line ${index + 1} is not "<sha256>  <name>": ${line}`);
      return;
    }
    const [, digest, name] = match;
    if (listed.has(name)) {
      problems.push(`${name} is listed twice`);
      return;
    }
    listed.set(name, digest);
  });

  for (const [name, digest] of listed) {
    if (!PRODUCTS.includes(name)) {
      problems.push(`${name} is listed but is not a handed-out download (${PRODUCTS.join(' or ')})`);
      continue;
    }
    const bytes = files.get(name) ?? null;
    if (bytes === null) {
      problems.push(`${name} is listed but is not staged beside the manifest`);
      continue;
    }
    const actual = sha256(bytes);
    if (actual !== digest) {
      problems.push(`${name} is listed as ${digest} but hashes to ${actual}`);
    }
  }

  for (const name of PRODUCTS) {
    if ((files.get(name) ?? null) !== null && !listed.has(name)) {
      problems.push(`${name} is staged but not listed, so its download has no checksum`);
    }
  }

  return problems;
}

async function main() {
  const target = path.join(process.cwd(), STAGED);
  const manifest = await readFile(path.join(target, MANIFEST), 'utf8').catch(() => null);

  const files = new Map();
  for (const name of PRODUCTS) {
    files.set(name, await readFile(path.join(target, name)).catch(() => null));
  }

  const problems = sumsProblems({ manifest, files });
  if (problems.length === 0) {
    const count = [...files.values()].filter(Boolean).length;
    console.log(`OK ${STAGED}/${MANIFEST} matches the ${count} download${count === 1 ? '' : 's'} it lists`);
    return;
  }

  for (const problem of problems) console.error(`::error::${STAGED}/${MANIFEST}: ${problem}`);
  console.error('\nRun npm run stage:coopbook-downloads and commit the result.');
  process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main();
}
