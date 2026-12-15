/*
 * Coopbook's offline shell: a device can keep the old app.js from its browser
 * cache after a deploy, so the worker revalidates its network fetches and drops
 * older coopbook-* caches, prefetches the shell, and the page loads app.js
 * without a version query. The rules live in scripts/check-coopbook-offline.mjs,
 * which also runs them against the deployed site, so the source and the deploy
 * are checked by the same code.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  checkSite,
  closingLine,
  main,
  offlineRefreshProblems,
} from '../scripts/check-coopbook-offline.mjs';

const appDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'apps', 'coopbook');
const worker = readFileSync(path.join(appDir, 'sw.js'), 'utf8');
const page = readFileSync(path.join(appDir, 'index.html'), 'utf8');

const SITE = 'https://coopbook.test';

/**
 * A deployed site that answers from a per-path queue of statuses, so a test can
 * make a file blip once, stay broken, or come back stale. The last status for a
 * path repeats once the queue runs out.
 */
function deployedSite(queues) {
  const hits = [];
  const fetchImpl = async (url) => {
    const { pathname } = new URL(url);
    const name = pathname.replace(/^\//, '');
    hits.push(name);
    const queue = queues[name] ?? [200];
    const status = queue.length > 1 ? queue.shift() : queue[0];
    if (status instanceof Error) throw status;
    if (status === 200) {
      const body = name === 'sw.js' ? worker : name === 'index.html' ? page : 'file';
      return new Response(body, { status: 200 });
    }
    return new Response('no', { status });
  };
  return { fetchImpl, hits };
}

const fast = { delayMs: 0, fetchImpl: undefined };

function problems({ worker: changedWorker = worker, page: changedPage = page } = {}) {
  return offlineRefreshProblems({ worker: changedWorker, page: changedPage });
}

describe('coopbook offline script refresh', () => {
  it('passes on the shipped worker and page', () => {
    expect(problems()).toEqual([]);
  });

  it('catches a worker that replays the browser cache', () => {
    const replayed = worker.replace("fetch(request, { cache: 'no-cache' })", 'fetch(request)');
    expect(problems({ worker: replayed })).toEqual([
      expect.stringContaining('revalidates its network fetch'),
    ]);
  });

  it('catches a page that names a versioned app.js again', () => {
    const versioned = page.replace('src="app.js"', 'src="app.js?v=3"');
    expect(problems({ page: versioned })).toEqual([
      expect.stringContaining('loads app.js?v=3 instead of the unversioned app.js'),
    ]);
  });

  it('catches an activate handler that deletes other caches', () => {
    const leaky = worker.replace("key !== CACHE && key.startsWith('coopbook-')", 'key !== CACHE');
    expect(problems({ worker: leaky })).toEqual([
      expect.stringContaining('limits deletion to coopbook-* caches'),
    ]);
  });

  it('catches an install prefetch that drops app.js', () => {
    const dropped = worker.replace("'./app.js', ", '');
    expect(problems({ worker: dropped })).toEqual([
      expect.stringContaining('SHELL no longer lists ./app.js'),
    ]);
  });
});

describe('coopbook offline check retry', () => {
  it('reports a healthy site on the first attempt', async () => {
    const site = deployedSite({});
    const result = await checkSite(SITE, { ...fast, fetchImpl: site.fetchImpl });
    expect(result).toEqual({ attempt: 1, kind: 'ready', problems: [] });
    expect(site.hits).toEqual(['sw.js', 'index.html']);
  });

  it('retries a blip once and reports the site as ready', async () => {
    const site = deployedSite({ 'sw.js': [503, 200] });
    const result = await checkSite(SITE, { ...fast, fetchImpl: site.fetchImpl });
    expect(result).toMatchObject({ attempt: 2, kind: 'ready', problems: [] });
    expect(site.hits).toEqual(['sw.js', 'sw.js', 'index.html']);
  });

  it('makes one request per file per attempt, never a retry inside the loop', async () => {
    const site = deployedSite({ 'sw.js': [500] });
    const result = await checkSite(SITE, { ...fast, attempts: 4, fetchImpl: site.fetchImpl });
    expect(result).toMatchObject({ attempt: 4, kind: 'unreadable' });
    expect(result.problems).toEqual([expect.stringContaining('HTTP 500')]);
    expect(site.hits).toEqual(['sw.js', 'sw.js', 'sw.js', 'sw.js']);
  });

  it('waits out a 404, which a fresh deploy answers until it lands', async () => {
    const site = deployedSite({ 'index.html': [404, 404, 200] });
    const result = await checkSite(SITE, { ...fast, fetchImpl: site.fetchImpl });
    expect(result).toMatchObject({ attempt: 3, kind: 'ready' });
    expect(site.hits.filter((hit) => hit === 'index.html')).toHaveLength(3);
  });

  it('gives up at once on a status waiting cannot fix', async () => {
    const site = deployedSite({ 'sw.js': [403] });
    const result = await checkSite(SITE, { ...fast, attempts: 6, fetchImpl: site.fetchImpl });
    expect(result).toMatchObject({ attempt: 1, kind: 'unreadable' });
    expect(result.problems).toEqual([expect.stringContaining('HTTP 403')]);
    expect(site.hits).toEqual(['sw.js']);
  });

  it('tells a stale shell apart from a site it could not read', async () => {
    const stale = page.replace('src="app.js"', 'src="app.js?v=3"');
    const site = deployedSite({});
    const fetchImpl = async (url) =>
      new URL(url).pathname === '/index.html'
        ? new Response(stale, { status: 200 })
        : site.fetchImpl(url);
    const result = await checkSite(SITE, { ...fast, attempts: 2, fetchImpl });
    expect(result).toMatchObject({ attempt: 2, kind: 'stale' });
    expect(result.problems).toEqual([expect.stringContaining('loads app.js?v=3')]);
  });

  it('treats a dropped connection as worth waiting for', async () => {
    const site = deployedSite({ 'sw.js': [new Error('fetch failed'), 200] });
    const result = await checkSite(SITE, { ...fast, fetchImpl: site.fetchImpl });
    expect(result).toMatchObject({ attempt: 2, kind: 'ready' });
  });
});

/** Run main() against a stub site and capture everything it printed. */
async function run(base, queues, { attempts = 2, fetchImpl } = {}) {
  const site = deployedSite(queues);
  const out = [];
  const err = [];
  const exit = [];
  const code = await main({
    base,
    run: (target) =>
      checkSite(target, {
        attempts,
        delayMs: 0,
        fetchImpl: fetchImpl ?? site.fetchImpl,
      }),
    log: (line) => out.push(line),
    error: (line) => err.push(line),
    setExitCode: (value) => exit.push(value),
  });
  return { code, out, err, exit, hits: site.hits };
}

describe('coopbook offline report', () => {
  it('closes with a redeploy when the site answers but serves a stale shell', async () => {
    const stale = page.replace('src="app.js"', 'src="app.js?v=3"');
    const { code, out, err, exit } = await run(SITE, {}, {
      fetchImpl: async (url) =>
        new URL(url).pathname === '/index.html'
          ? new Response(stale, { status: 200 })
          : new Response(worker, { status: 200 }),
    });

    expect(code).toBe(1);
    expect(out).toEqual([]);
    expect(err.at(-1)).toBe(`\n${SITE} serves a stale offline shell. Deploy it from this commit.`);
    expect(err.join('\n')).toContain('index.html loads app.js?v=3');
    expect(err.join('\n')).not.toContain('could not be read');
    expect(exit).toEqual([1]);
  });

  it('closes with the site being down when it could not be read', async () => {
    const { code, out, err, exit } = await run(SITE, { 'sw.js': [500] });

    expect(code).toBe(1);
    expect(out).toEqual([]);
    expect(err.at(-1)).toBe(
      `\n${SITE} could not be read after 2 attempts. ` +
        'That is a failure of the site rather than of its shell; check it is up.',
    );
    expect(err[0]).toBe(`::error::${SITE}: ${SITE}/sw.js: HTTP 500`);
    expect(err.join('\n')).not.toContain('stale offline shell');
    expect(exit).toEqual([1]);
  });

  it('says one attempt when waiting could not have helped', async () => {
    const { err } = await run(SITE, { 'sw.js': [403] }, { attempts: 6 });
    expect(err.at(-1)).toContain('could not be read after 1 attempt.');
  });

  it('prints the OK line and sets no exit code for a healthy site', async () => {
    const { code, out, err, exit } = await run(SITE, {});

    expect(code).toBe(0);
    expect(out).toEqual([`OK ${SITE} still refreshes the offline shell (ready on attempt 1).`]);
    expect(err).toEqual([]);
    expect(exit).toEqual([]);
  });

  it('reports a check that blew up instead of a verdict', async () => {
    const errors = [];
    const exit = [];
    const code = await main({
      base: SITE,
      run: async () => {
        throw new Error('something unexpected');
      },
      log: () => {},
      error: (line) => errors.push(line),
      setExitCode: (value) => exit.push(value),
    });

    expect(code).toBe(1);
    expect(errors).toEqual(['::error::something unexpected']);
    expect(exit).toEqual([1]);
  });

  it('names the outcome in one closing line, whatever the kind', () => {
    expect(closingLine(SITE, { kind: 'ready', attempt: 1 })).toContain('still refreshes');
    expect(closingLine(SITE, { kind: 'stale', attempt: 2 })).toContain('stale offline shell');
    expect(closingLine(SITE, { kind: 'unreadable', attempt: 6 })).toContain('after 6 attempts');
  });
});
