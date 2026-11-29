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
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();
const dist = path.join(root, 'dist');
const siteFile = path.join(root, '.wrangler', 'site.json');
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
  try {
    return JSON.parse(await readFile(siteFile, 'utf8'));
  } catch {
    console.error(`Missing ${path.relative(root, siteFile)}. Create a Sites project first.`);
    process.exit(1);
  }
}

function gitCommit() {
  try {
    const sha = execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
      cwd: root,
      encoding: 'utf8',
    }).trim();
    const dirty = execFileSync('git', ['status', '--porcelain'], {
      cwd: root,
      encoding: 'utf8',
    }).trim();
    return dirty ? `${sha}-dirty` : sha;
  } catch {
    return 'unknown';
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

  console.log('3/3 Fingerprinting dist');
  const { id, files } = await buildId();
  const info = {
    buildId: id,
    commit: gitCommit(),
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

let drifted = false;
for (const target of targets) {
  let live = null;
  try {
    const response = await fetch(`${target.url}/version.json?t=${Date.now()}`, {
      cache: 'no-store',
    });
    if (response.ok) live = await response.json();
    else console.error(`${target.name}: HTTP ${response.status} for /version.json`);
  } catch (error) {
    console.error(`${target.name}: ${error instanceof Error ? error.message : String(error)}`);
  }
  const match = live?.buildId === local.buildId;
  if (!match) drifted = true;
  console.log(
    `${match ? 'OK      ' : 'DRIFTED '} ${target.name.padEnd(10)} live ${live?.buildId ?? 'unknown'} · local ${local.buildId}`,
  );
}

if (drifted) {
  console.error('\nAt least one live environment does not serve the current build. Redeploy it.');
  process.exitCode = 1;
} else {
  console.log('\nBoth environments serve the current build.');
}
