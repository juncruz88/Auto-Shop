#!/usr/bin/env node
/**
 * Guards Coopbook's offline shell on the deployed site. It fetches the live
 * sw.js and index.html and checks that the worker revalidates its network
 * fetches, drops older coopbook-* caches on activate, prefetches app.js, and
 * that the page loads app.js without a version query. Run it right after the
 * Sites deploy, so a stale shell cannot go unnoticed:
 *
 *   npm run check:coopbook-offline
 *   node scripts/check-coopbook-offline.mjs https://preview.example.com
 *
 * tests/coopbook-offline-refresh.test.mjs runs `offlineRefreshProblems` on
 * the shipped files, so the same rules guard the source and the deploy, and
 * covers the single retry loop below.
 */
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { fetchOnce, sleep, transientStatus } from './live-fetch.mjs';

export const SITE = 'https://coopbook-yhb3wz.freebuff.site';

/** Every way the shipped worker or page stops refreshing the offline shell. */
export function offlineRefreshProblems({ worker, page }) {
  const problems = [];
  const section = (start, end) => {
    const from = worker.indexOf(start);
    if (from < 0) return null;
    const to = worker.indexOf(end, from + start.length);
    return to < 0 ? null : worker.slice(from, to);
  };

  if (!/fetch\(request,\s*\{\s*cache:\s*'no-cache'\s*\}\)/.test(worker)) {
    problems.push("sw.js no longer revalidates its network fetch ({ cache: 'no-cache' })");
  }

  const install = section("addEventListener('install'", "});\n\nself.addEventListener");
  if (!install) {
    problems.push('sw.js has no install handler before the activate handler');
  } else if (!/cache\.addAll\(SHELL\)/.test(install)) {
    problems.push('install no longer prefetches the SHELL list');
  }

  const activate = section("addEventListener('activate'", "});\n\nself.addEventListener");
  if (!activate) {
    problems.push('sw.js has no activate handler before the fetch handler');
  } else {
    if (!/key !== CACHE/.test(activate)) {
      problems.push('activate no longer keeps the current cache');
    }
    if (!/key\.startsWith\('coopbook-'\)/.test(activate)) {
      problems.push("activate no longer limits deletion to coopbook-* caches");
    }
    if (!/caches\.delete\(key\)/.test(activate)) {
      problems.push('activate no longer deletes the caches it drops');
    }
  }

  const shell = section('const SHELL = [', '];');
  if (!shell) {
    problems.push('sw.js has no SHELL list');
  } else if (!shell.includes("'./app.js'")) {
    problems.push('SHELL no longer lists ./app.js');
  }

  const script = page.match(/<script\b[^>]*\bsrc="([^"]*app\.js[^"]*)"/);
  if (!script) {
    problems.push('index.html no longer loads app.js');
  } else if (script[1] !== 'app.js') {
    problems.push(`index.html loads ${script[1]} instead of the unversioned app.js`);
  }

  return problems;
}

/** A deployed file that could not be read, and whether waiting might fix it. */
export class Unreadable extends Error {
  constructor(message, { worthWaiting }) {
    super(message);
    this.name = 'Unreadable';
    this.worthWaiting = worthWaiting;
  }
}

/**
 * One fetch of one deployed file, no retry of its own: `checkSite` owns the
 * single retry policy, so a failure here is classified and handed back to it
 * rather than retried twice over.
 */
async function read(url, fetchImpl) {
  let response;
  try {
    response = await fetchOnce(url, { fetchImpl });
  } catch (error) {
    // A dropped connection says nothing about the deploy, so it is worth a wait.
    const reason = error instanceof Error ? error.message : String(error);
    throw new Unreadable(`${url}: ${reason}`, { worthWaiting: true });
  }
  if (response.ok) return response.text();

  // A 5xx, 408 or 429 is the edge having a bad moment and a 404 is a deploy
  // that has not reached this file yet; both clear on their own. A 403 or a 410
  // will not, so it is reported at once instead of after every attempt.
  throw new Unreadable(`${url}: HTTP ${response.status}`, {
    worthWaiting: transientStatus(response.status) || response.status === 404,
  });
}

/**
 * Read the deployed shell until it is ready, then report what is wrong. This is
 * the check's only retry policy: one fetch per file per attempt, so a site that
 * is genuinely broken costs at most `attempts` x 2 requests and is named within
 * seconds when the failure is one waiting cannot fix.
 *
 * The last outcome says which kind of failure it was — a site that could not be
 * read, or one that answered but serves a stale shell — so the report can tell a
 * blip from a deploy that needs replacing.
 */
export async function checkSite(
  base,
  { attempts = 6, delayMs = 5000, fetchImpl = fetch } = {},
) {
  let last = { kind: 'unreadable', problems: ['no attempt was made'] };

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const problems = offlineRefreshProblems({
        worker: await read(`${base}/sw.js`, fetchImpl),
        page: await read(`${base}/index.html`, fetchImpl),
      });
      last = { kind: problems.length === 0 ? 'ready' : 'stale', problems };
    } catch (error) {
      if (!(error instanceof Unreadable)) throw error;
      last = { kind: 'unreadable', problems: [error.message] };
      if (!error.worthWaiting) return { attempt, ...last };
    }

    if (last.kind === 'ready') return { attempt, ...last };
    if (attempt < attempts) await sleep(delayMs);
  }

  return { attempt: attempts, ...last };
}

/**
 * The report the check leaves behind. Every failing kind ends with one closing
 * line, because the reader's next move is different: a stale shell needs a
 * deploy from this commit, while a site that could not be read needs looking at
 * rather than redeploying. `main` and its tests both go through here.
 */
export function closingLine(base, { kind, attempt }) {
  if (kind === 'ready') {
    return `OK ${base} still refreshes the offline shell (ready on attempt ${attempt}).`;
  }
  if (kind === 'stale') {
    return `${base} serves a stale offline shell. Deploy it from this commit.`;
  }
  return (
    `${base} could not be read after ${attempt} attempt${attempt === 1 ? '' : 's'}. ` +
    'That is a failure of the site rather than of its shell; check it is up.'
  );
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
  for (const problem of outcome.problems) error(`::error::${base}: ${problem}`);
  error(`\n${closingLine(base, outcome)}`);
  return 1;
}

/**
 * Run the check against `base` and report it. Every part is injectable so the
 * closing line for each outcome is covered by a test rather than by a live site.
 */
export async function main({
  base = (process.argv[2] ?? SITE).replace(/\/+$/, ''),
  run = checkSite,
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
