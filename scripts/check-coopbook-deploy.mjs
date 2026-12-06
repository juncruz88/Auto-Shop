#!/usr/bin/env node
/**
 * Compares the deployed Coopbook site to the pushed source, the way
 * deploy:verify compares both Ridgeline environments. Coopbook has no build
 * step: the site is served straight from apps/coopbook, so the build ID is
 * hashed from HEAD's own files. A deploy from an older commit — or one that
 * never happened — is then a different build, with no stamp to trust.
 *
 *   npm run check:coopbook-deploy
 *   node scripts/check-coopbook-deploy.mjs https://preview.example.com
 *
 * tests/coopbook-offline-refresh.test.mjs guards the shell rules themselves;
 * this checks which build the deployed site actually serves.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const SITE = 'https://coopbook-yhb3wz.freebuff.site';

/**
 * The shell sw.js keeps, which is what a deploy replaces: a page, script,
 * stylesheet, worker, manifest, icon or release-notes change all move the ID.
 */
export const SHELL_FILES = [
  'index.html',
  'app.js',
  'styles.css',
  'sw.js',
  'manifest.webmanifest',
  'icon.svg',
  'RELEASE-NOTES.md',
];

/** A build ID over file names and bytes, so a rename or an edit moves it. */
export function buildId(files) {
  const hash = createHash('sha256');
  for (const file of files) {
    hash.update(file.path);
    hash.update(file.bytes);
  }
  return hash.digest('hex').slice(0, 16);
}

function headFiles() {
  return SHELL_FILES.map((file) => ({
    path: file,
    // HEAD's bytes, not the working tree's: a local edit must not make an
    // older deploy look current.
    bytes: execFileSync('git', ['show', `HEAD:apps/coopbook/${file}`], {
      maxBuffer: 16 * 1024 * 1024,
    }),
  }));
}

async function deployedFile(base, file) {
  const response = await fetch(`${base}/${file}?t=${Date.now()}`, { cache: 'no-store' });
  if (!response.ok) return { path: file, error: `HTTP ${response.status}` };
  return { path: file, bytes: Buffer.from(await response.arrayBuffer()) };
}

async function main() {
  const base = (process.argv[2] ?? SITE).replace(/\/+$/, '');
  try {
    const head = headFiles();
    const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
      encoding: 'utf8',
    }).trim();

    const live = [];
    for (const file of SHELL_FILES) live.push(await deployedFile(base, file));

    const missing = live.filter((file) => file.error);
    if (missing.length > 0) {
      for (const file of missing) console.error(`::error::${base}/${file.path}: ${file.error}`);
      console.error(`\n${base} does not serve the shell files. Deploy it from this commit.`);
      process.exitCode = 1;
      return;
    }

    const drifted = live
      .filter((file, index) => !file.bytes.equals(head[index].bytes))
      .map((file) => file.path);
    if (drifted.length === 0) {
      console.log(`OK ${base} serves HEAD ${commit} (build ${buildId(head)}).`);
      return;
    }
    console.error(
      `::error::${base} does not serve HEAD ${commit}: ${drifted.join(', ')} differ ` +
        `(live build ${buildId(live)}, expected ${buildId(head)}). Redeploy it.`,
    );
    process.exitCode = 1;
  } catch (error) {
    console.error(`::error::${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main();
}
