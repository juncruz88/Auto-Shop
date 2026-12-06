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
 * the shipped files, so the same rules guard the source and the deploy.
 */
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { fetchLive } from './live-fetch.mjs';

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

async function read(url) {
  // A dropped connection or a 5xx from the edge is a blip, not a stale shell,
  // so the shared retry absorbs it before the file is reported as unreadable.
  const response = await fetchLive(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.text();
}

/**
 * Fetch the deployed shell until it is ready, then report what is missing. The
 * outer loop is about the deploy rather than the network: a site that has just
 * been replaced can answer 404 or serve a stale shell for a few seconds.
 */
export async function checkSite(base, { attempts = 6, delayMs = 5000 } = {}) {
  let problems = [];
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      problems = offlineRefreshProblems({
        worker: await read(`${base}/sw.js`),
        page: await read(`${base}/index.html`),
      });
    } catch (error) {
      problems = [error instanceof Error ? error.message : String(error)];
    }
    if (problems.length === 0) return { attempt, problems };
    if (attempt < attempts) await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
  return { attempt: attempts, problems };
}

async function main() {
  const base = (process.argv[2] ?? SITE).replace(/\/+$/, '');
  try {
    const { attempt, problems } = await checkSite(base);
    if (problems.length === 0) {
      console.log(`OK ${base} still refreshes the offline shell (ready on attempt ${attempt}).`);
      return;
    }
    for (const problem of problems) console.error(`::error::${base}: ${problem}`);
    process.exitCode = 1;
  } catch (error) {
    console.error(`::error::${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main();
}
