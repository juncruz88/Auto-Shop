#!/usr/bin/env node
/**
 * Copies the built Coopbook downloads into the site so the deployed worker
 * serves them, and writes downloads/SHA256SUMS next to them:
 *
 *   /downloads/coopbook.html
 *   /downloads/SHA256SUMS
 *
 * The APK is withheld unless the build recorded a release key
 * (downloads/coopbook.apk.signing says "release"). A debug-signed APK can never
 * be replaced by a release build on a phone that installed it, so it must not
 * be handed out from the site; the build refuses to sign with the debug key
 * unless COOPBOOK_ALLOW_DEBUG_SIGNING=1, which only marks it as a test build.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();
const target = path.join(root, 'apps', 'coopbook', 'downloads');

await mkdir(target, { recursive: true });

const signing = await readFile(path.join(root, 'downloads', 'coopbook.apk.signing'), 'utf8').catch(
  () => '',
);
const publishApk = signing.trim() === 'release';
const files = publishApk ? ['coopbook.html', 'coopbook.apk'] : ['coopbook.html'];

if (!publishApk) {
  await rm(path.join(target, 'coopbook.apk'), { force: true });
  console.log(
    'Withholding coopbook.apk: the last build was not signed with a release key.\n' +
      'Build it with COOPBOOK_KEYSTORE (and the other COOPBOOK_* key variables) to publish it.',
  );
}

const lines = [];
for (const name of files) {
  const bytes = await readFile(path.join(root, 'downloads', name));
  await writeFile(path.join(target, name), bytes);
  lines.push(`${createHash('sha256').update(bytes).digest('hex')}  ${name}`);
  console.log(`Staged downloads/${name} (${Math.round(bytes.length / 1024)} KB)`);
}

await writeFile(path.join(target, 'SHA256SUMS'), `${lines.join('\n')}\n`);
console.log(`Staged downloads/SHA256SUMS (${lines.length} file${lines.length === 1 ? '' : 's'})`);
