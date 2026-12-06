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
 *   npm run deploy:coopbook:verify   this check and the offline one, post-deploy
 *
 * The file list is sw.js's SHELL list plus sw.js itself, which the worker can
 * never cache, plus the three files staging hands out, and the URL is the
 * offline check's, so the two scripts cannot drift apart.
 * tests/coopbook-build-id.test.mjs guards both rules, and
 * tests/coopbook-deploy-report.test.mjs pins the report below.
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

function headCommit() {
  return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
}

/**
 * HEAD's files and what the site serves for each. `head`, `commit` and
 * `fetchFile` are injectable so a test can stand in for the repository and the
 * site instead of needing both.
 */
export async function checkDeploy(
  base,
  { head = headFiles(), commit = headCommit(), fetchFile = deployedFile } = {},
) {
  const live = [];
  for (const file of head) live.push(await fetchFile(base, file.path));
  return deployOutcome({ head, live, commit });
}

/**
 * Compare what HEAD deploys with what the site serves. The outcome says which
 * kind of failure it was, because the reader's next move differs: a file the
 * site does not serve at all needs a deploy that lands, while a served file that
 * differs is an older deploy to replace.
 */
export function deployOutcome({ head, live, commit }) {
  const missing = live.filter((file) => file.error);
  if (missing.length > 0) {
    return {
      kind: 'missing',
      commit,
      build: buildId(head),
      missing: missing.map((file) => ({ path: file.path, message: file.error })),
    };
  }

  const drifted = live
    .filter((file, index) => !file.bytes.equals(head[index].bytes))
    .map((file) => file.path);
  if (drifted.length === 0) return { kind: 'ready', commit, build: buildId(head) };
  return {
    kind: 'drifted',
    commit,
    build: buildId(head),
    liveBuild: buildId(live),
    drifted,
  };
}

/**
 * The report's closing line. Every failing kind ends with one, so the reader
 * learns what to do rather than only what differs.
 */
export function closingLine(base, outcome) {
  if (outcome.kind === 'ready') {
    return `OK ${base} serves HEAD ${outcome.commit} (build ${outcome.build}).`;
  }
  if (outcome.kind === 'drifted') {
    return (
      `${base} does not serve HEAD ${outcome.commit}: ${outcome.drifted.join(', ')} differ ` +
      `(live build ${outcome.liveBuild}, expected ${outcome.build}). Redeploy it.`
    );
  }
  return `${base} does not serve every file HEAD deploys. Deploy it from this commit.`;
}

/**
 * Report one outcome and return the exit code it deserves. The writers are
 * injected so a test can read exactly what a run would print.
 */
export function report(base, outcome, { log = console.log, error = console.error } = {}) {
  if (outcome.kind === 'ready') {
    log(closingLine(base, outcome));
    return 0;
  }
  if (outcome.kind === 'missing') {
    for (const file of outcome.missing) error(`::error::${base}/${file.path}: ${file.message}`);
    error(`\n${closingLine(base, outcome)}`);
    return 1;
  }
  error(`::error::${closingLine(base, outcome)}`);
  return 1;
}

/**
 * Run the check against `base` and report it. Every part is injectable so each
 * kind of failure has its lines pinned by a test rather than by a live site.
 */
export async function main({
  base = (process.argv[2] ?? SITE).replace(/\/+$/, ''),
  run = checkDeploy,
  log = console.log,
  error = console.error,
  setExitCode = (code) => {
    process.exitCode = code;
  },
} = {}) {
  try {
    const code = report(base, await run(base), { log, error });
    if (code !== 0) setExitCode(code);
    return code;
  } catch (failure) {
    error(`::error::${failure instanceof Error ? failure.message : String(failure)}`);
    setExitCode(1);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main();
}
