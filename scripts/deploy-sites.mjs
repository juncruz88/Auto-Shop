#!/usr/bin/env node
/**
 * Rebuilds the deployable site from the current source and fingerprints it so
 * the live Sites environments can be checked for drift.
 *
 *   node scripts/deploy-sites.mjs            rebuild dist, then print deploy info
 *   node scripts/deploy-sites.mjs --verify   compare both live sites to dist
 *
 * The upload itself is the Freebuff Sites deploy step: no Sites credentials are
 * available inside the workspace, so this script stops at a verified `dist/`
 * plus `dist/version.json`, which is what gets served and compared.
 *
 * --verify reads every live file through scripts/live-fetch.mjs, the same rules
 * the Coopbook live checks use: three attempts a second apart for a dropped
 * connection, a 5xx, a 408 or a 429, none for a 404, and a deadline on each
 * attempt so a stalled connection fails the run instead of hanging it.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fetchLive } from './live-fetch.mjs';

const root = process.cwd();
const dist = path.join(root, 'dist');
const siteFile = path.join(root, 'sites.config.json');
const verifyOnly = process.argv.includes('--verify');

const required = [
  'index.html',
  'manifest.webmanifest',
  'sw.js',
  'icons/apple-touch-icon.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
];

async function walk(dir, base = dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await walk(full, base)));
    else files.push(path.relative(base, full).split(path.sep).join('/'));
  }
  return files.sort();
}

async function buildId() {
  const files = (await walk(dist)).filter((file) => file !== 'version.json');
  const hash = createHash('sha256');
  for (const file of files) {
    hash.update(file);
    hash.update(await readFile(path.join(dist, file)));
  }
  return { id: hash.digest('hex').slice(0, 16), files: files.length };
}

async function readSite() {
  let site;
  try {
    site = JSON.parse(await readFile(siteFile, 'utf8'));
  } catch {
    console.error(`Missing or unreadable ${path.relative(root, siteFile)}.`);
    process.exit(1);
  }
  for (const key of ['siteId', 'previewUrl', 'productionUrl']) {
    if (typeof site[key] !== 'string' || site[key].length === 0) {
      console.error(`${path.relative(root, siteFile)} is missing ${key}.`);
      process.exit(1);
    }
  }
  return site;
}

function gitHead() {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
      cwd: root,
      encoding: 'utf8',
    }).trim();
  } catch {
    return 'unknown';
  }
}

function gitCommit() {
  const sha = gitHead();
  try {
    // Only tracked changes make the build unreproducible. Untracked files (a
    // zipped downloads folder, a stray log) are not part of dist/, so they must
    // not label an identical build as dirty and fail --verify.
    const dirty = execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], {
      cwd: root,
      encoding: 'utf8',
    }).trim();
    return dirty ? `${sha}-dirty` : sha;
  } catch {
    return sha;
  }
}

if (!verifyOnly) {
  console.log('1/3 Building from source (TypeScript check + Vite build)');
  execFileSync('npm', ['run', 'build'], { cwd: root, stdio: 'inherit' });

  console.log('2/3 Checking the deployable output');
  for (const file of required) {
    const info = await stat(path.join(dist, file)).catch(() => null);
    if (!info?.isFile() || info.size === 0) {
      console.error(`Build output is missing ${file}`);
      process.exit(1);
    }
  }
  const html = await readFile(path.join(dist, 'index.html'), 'utf8');
  const refs = [...html.matchAll(/(?:src|href)="\.?\/?(assets\/[^"]+)"/g)].map((m) => m[1]);
  if (refs.length === 0) {
    console.error('index.html references no built assets — the build looks wrong');
    process.exit(1);
  }
  for (const ref of refs) {
    const info = await stat(path.join(dist, ref)).catch(() => null);
    if (!info?.isFile()) {
      console.error(`index.html references ${ref}, which was not built`);
      process.exit(1);
    }
  }

  console.log('3/3 Stamping index.html and fingerprinting dist');
  const commit = gitCommit();
  const indexPath = path.join(dist, 'index.html');
  const stamped = (await readFile(indexPath, 'utf8')).replace(
    /(<meta name="app-build" content=")[^"]*(")/,
    `$1${commit}$2`,
  );
  if (!stamped.includes('name="app-build"')) {
    console.error('index.html has no app-build meta tag to stamp');
    process.exit(1);
  }
  await writeFile(indexPath, stamped);
  const { id, files } = await buildId();
  const info = {
    buildId: id,
    commit,
    builtAt: new Date().toISOString(),
    files,
  };
  await writeFile(path.join(dist, 'version.json'), `${JSON.stringify(info, null, 2)}\n`);
  console.log(`Build ${info.buildId} (${info.files} files, commit ${info.commit})`);
}

const site = await readSite();
const local = await readFile(path.join(dist, 'version.json'), 'utf8').then(
  (text) => JSON.parse(text),
  () => null,
);

const targets = [
  { name: 'preview', url: site.previewUrl },
  { name: 'production', url: site.productionUrl },
];

if (!verifyOnly) {
  console.log(`\nDeployable: dist/  manifest: sites.manifest.json`);
  console.log(`Site: ${site.siteId}`);
  for (const target of targets) console.log(`  ${target.name.padEnd(10)} ${target.url}`);
  console.log(
    '\nNext: run the Sites deploy for both environments, then `npm run deploy:verify` to prove they serve this build.',
  );
  process.exit(0);
}

if (!local) {
  console.error('No dist/version.json found. Run `npm run deploy:sites` first.');
  process.exit(1);
}

const downloadFiles = ['ridgeline-auto-shop.apk', 'ridgeline-auto-shop.html'];
const trackedDownloads = new Map();
for (const file of downloadFiles) {
  const bytes = await readFile(path.join(root, 'downloads', file)).catch(() => null);
  if (!bytes) {
    console.error(`Missing tracked downloads/${file}.`);
    process.exitCode = 1;
    continue;
  }
  trackedDownloads.set(file, createHash('sha256').update(bytes).digest('hex'));
}

const head = gitHead();
if (local.commit !== head) {
  console.error(
    `dist/ is labelled ${local.commit} but HEAD is ${head}. Commit the source, rerun deploy:sites, and redeploy.`,
  );
  process.exitCode = 1;
}

let drifted = false;
for (const target of targets) {
  let live = null;
  try {
    const response = await fetchLive(`${target.url}/version.json`);
    if (response.ok) live = await response.json();
    else console.error(`${target.name}: HTTP ${response.status} for /version.json`);
  } catch (error) {
    console.error(`${target.name}: ${error instanceof Error ? error.message : String(error)}`);
  }
  let liveMeta = 'missing';
  try {
    const page = await fetchLive(`${target.url}/`);
    if (page.ok) {
      liveMeta =
        /<meta name="app-build" content="([^"]*)"/.exec(await page.text())?.[1] ?? 'missing';
    }
  } catch {
    // Reported below as a drift when the meta tag cannot be read.
  }
  const buildMatches = live?.buildId === local.buildId;
  const commitMatches = live?.commit === local.commit;
  const metaMatches = liveMeta === local.commit;
  if (!buildMatches || !commitMatches || !metaMatches) drifted = true;
  console.log(
    `${buildMatches && commitMatches && metaMatches ? 'OK      ' : 'DRIFTED '} ${target.name.padEnd(10)} live ${live?.buildId ?? 'unknown'}/${live?.commit ?? 'unknown'} html ${liveMeta} · expected ${local.buildId}/${local.commit}`,
  );

  for (const file of downloadFiles) {
    const expected = trackedDownloads.get(file);
    let liveHash = 'unreachable';
    let size = 0;
    try {
      const response = await fetchLive(`${target.url}/downloads/${file}`);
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
    const matches = Boolean(expected) && liveHash === expected;
    if (!matches) drifted = true;
    console.log(
      `  ${matches ? 'OK  ' : 'DIFF'} ${target.name.padEnd(10)} ${file} ${
        matches ? liveHash.slice(0, 12) : `live ${liveHash.slice(0, 20)} · expected ${expected?.slice(0, 12) ?? 'missing'}`
      }${size ? ` (${size} B)` : ''}`,
    );
  }
}

if (drifted) {
  console.error(
    '\nAt least one live environment does not serve this build, commit or download checksum. Redeploy it.',
  );
  process.exitCode = 1;
} else if (local.commit === head) {
  console.log('\nBoth environments serve the current build from the pushed source.');
}
