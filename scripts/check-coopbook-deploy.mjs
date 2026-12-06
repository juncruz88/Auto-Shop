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
 * The file list is sw.js's SHELL list plus sw.js itself, which the worker can
 * never cache, plus the three files staging hands out, and the URL is the
 * offline check's, so the two scripts cannot drift apart.
 * tests/coopbook-build-id.test.mjs guards both rules.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { SITE } from './check-coopbook-offline.mjs';
import { fetchLive } from './live-fetch.mjs';

/**
 * The shell sw.js prefetches, which is what a deploy has to replace together.
 * './' is the page itself, so it names index.html and collapses with it.
 */
export function shellFiles(worker) {
  const list = worker.match(/const SHELL = \[([\s\S]*?)\];/);
  if (!list) throw new Error('sw.js has no SHELL list to read the deployed files from');
  const files = [...list[1].matchAll(/'\.\/([^']*)'/g)].map((match) => match[1] || 'index.html');
  return [...new Set(files)];
}

/** A build ID over file names and bytes, so a rename or an edit moves it. */
export function buildId(files) {
  const hash = createHash('sha256');
  for (const file of files) {
    hash.update(file.path);
    hash.update(file.bytes);
  }
  return hash.digest('hex').slice(0, 16);
}

/**
 * The files staging puts in apps/coopbook/downloads, which the site serves from
 * /downloads/: a deploy that kept an older copy hands out an older APK, single
 * file or manifest, and the manifest is what a download is checked against.
 */
export const DOWNLOAD_FILES = ['SHA256SUMS', 'coopbook.apk', 'coopbook.html'];

/**
 * The files a deploy replaces: the shell sw.js prefetches, plus the worker
 * itself, which its own SHELL list can never hold.
 */
export function deployedFiles(worker) {
  const files = shellFiles(worker);
  if (files.length === 0) throw new Error("sw.js's SHELL list names no ./ files");
  return files.includes('sw.js') ? files : [...files, 'sw.js'];
}

/**
 * Every path the check compares: the shell, the worker, and the downloads.
 */
export function deployedPaths(worker) {
  return [...deployedFiles(worker), ...DOWNLOAD_FILES.map((file) => `downloads/${file}`)];
}

function headFile(file) {
  // HEAD's bytes, not the working tree's: a local edit must not make an older
  // deploy look current.
  return execFileSync('git', ['show', `HEAD:apps/coopbook/${file}`], {
    maxBuffer: 16 * 1024 * 1024,
  });
}

function headFiles() {
  // The list comes from HEAD's worker too, so the check is about what HEAD
  // deploys rather than about what this working tree would.
  return deployedPaths(headFile('sw.js').toString('utf8')).map((file) => ({
    path: file,
    bytes: headFile(file),
  }));
}

async function deployedFile(base, file) {
  try {
    // A blip on one file must not fail the daily run, so a network error or a
    // 5xx is retried before it is reported.
    const response = await fetchLive(`${base}/${file}`);
    if (!response.ok) return { path: file, error: `HTTP ${response.status}` };
    return { path: file, bytes: Buffer.from(await response.arrayBuffer()) };
  } catch (error) {
    return { path: file, error: error instanceof Error ? error.message : String(error) };
  }
}

async function main() {
  const base = (process.argv[2] ?? SITE).replace(/\/+$/, '');
  try {
    const head = headFiles();
    const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
      encoding: 'utf8',
    }).trim();

    const live = [];
    for (const file of head) live.push(await deployedFile(base, file.path));

    const missing = live.filter((file) => file.error);
    if (missing.length > 0) {
      for (const file of missing) console.error(`::error::${base}/${file.path}: ${file.error}`);
      console.error(`\n${base} does not serve every file HEAD deploys. Deploy it from this commit.`);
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
