#!/usr/bin/env node
/**
 * Checks the committed single file is what `npm run build:coopbook-html`
 * produces now. downloads/coopbook.html is that build's output and
 * apps/coopbook/downloads/coopbook.html is the copy stage:coopbook-downloads
 * hands out, so a source change that was never rebuilt, or a rebuild that was
 * never staged, leaves a page on the site that no longer matches the app.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { buildSingleFile } from './coopbook-single-file.mjs';

const root = process.cwd();
const fresh = await buildSingleFile(path.join(root, 'apps', 'coopbook'));

const copies = [
  { file: 'downloads/coopbook.html', fix: 'npm run build:coopbook-html' },
  { file: 'apps/coopbook/downloads/coopbook.html', fix: 'npm run stage:coopbook-downloads' },
];

let failed = false;
for (const { file, fix } of copies) {
  const committed = await readFile(path.join(root, file), 'utf8').catch(() => null);
  if (committed === fresh) {
    console.log(`OK ${file} matches a fresh build`);
    continue;
  }
  failed = true;
  if (committed === null) {
    console.error(`::error::${file} is missing. Run ${fix} and commit the result.`);
  } else {
    console.error(
      `::error::${file} does not match a fresh build:coopbook-html (${committed.length} bytes committed, ${fresh.length} built). ` +
        `Run ${fix} and commit the result.`,
    );
  }
}

if (failed) process.exit(1);
