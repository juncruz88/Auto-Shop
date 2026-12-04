#!/usr/bin/env node
/**
 * Checks that both live Sites environments still serve the tracked downloads.
 *
 *   node scripts/check-live-downloads.mjs
 *
 * Compares the SHA-256 of each file in downloads/ with the bytes served at
 * `<site url>/downloads/<file>` on the preview and production environments.
 * It needs no build, so a scheduled run only answers "is the published APK and
 * HTML still the tracked one?".
 */
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();
const siteFile = path.join(root, 'sites.config.json');
const downloadFiles = ['ridgeline-auto-shop.apk', 'ridgeline-auto-shop.html'];

let site;
try {
  site = JSON.parse(await readFile(siteFile, 'utf8'));
} catch {
  console.error(`Missing or unreadable ${path.relative(root, siteFile)}.`);
  process.exit(1);
}

const targets = [
  { name: 'preview', url: site.previewUrl },
  { name: 'production', url: site.productionUrl },
];

let drifted = false;
for (const target of targets) {
  if (typeof target.url !== 'string' || target.url.length === 0) {
    console.error(`${path.relative(root, siteFile)} is missing a ${target.name} URL.`);
    drifted = true;
  }
}

const expected = new Map();
for (const file of downloadFiles) {
  const bytes = await readFile(path.join(root, 'downloads', file)).catch(() => null);
  if (!bytes) {
    console.error(`Missing tracked downloads/${file}.`);
    drifted = true;
    continue;
  }
  expected.set(file, createHash('sha256').update(bytes).digest('hex'));
}
if (drifted) process.exit(1);

for (const target of targets) {
  for (const file of downloadFiles) {
    let liveHash = 'unreachable';
    let size = 0;
    try {
      const response = await fetch(`${target.url}/downloads/${file}?t=${Date.now()}`, {
        cache: 'no-store',
      });
      if (response.ok) {
        const bytes = Buffer.from(await response.arrayBuffer());
        size = bytes.length;
        liveHash = createHash('sha256').update(bytes).digest('hex');
      } else {
        liveHash = `HTTP ${response.status}`;
      }
    } catch (error) {
      liveHash = error instanceof Error ? error.message : String(error);
    }
    const matches = liveHash === expected.get(file);
    if (!matches) drifted = true;
    console.log(
      `${matches ? 'OK  ' : 'DIFF'} ${target.name.padEnd(10)} ${file} ${
        matches
          ? liveHash.slice(0, 12)
          : `live ${liveHash.slice(0, 20)} · expected ${expected.get(file).slice(0, 12)}`
      }${size ? ` (${size} B)` : ''}`,
    );
  }
}

if (drifted) {
  console.error('\nA live environment does not serve the tracked downloads. Redeploy both environments.');
  process.exitCode = 1;
} else {
  console.log('\nBoth environments serve the tracked APK and HTML checksums.');
}
