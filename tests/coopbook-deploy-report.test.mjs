/*
 * The deploy check reports three outcomes — the site serves HEAD, it serves
 * files that differ (an older deploy), or it does not serve a file at all — and
 * each ends in one line saying what to do. scripts/check-coopbook-deploy.mjs
 * builds and prints those through `checkDeploy`, `report` and `main`, all
 * injectable, so the lines are pinned here rather than seen only on a live run.
 */
import { describe, expect, it } from 'vitest';
import {
  buildId,
  checkDeploy,
  closingLine,
  main,
  report,
} from '../scripts/check-coopbook-deploy.mjs';

const SITE = 'https://coopbook.test';
const COMMIT = 'abc1234';

const head = [
  { path: 'index.html', bytes: Buffer.from('the page') },
  { path: 'sw.js', bytes: Buffer.from('the worker') },
  { path: 'downloads/SHA256SUMS', bytes: Buffer.from('hash  coopbook.apk') },
];

/**
 * A site that answers for a path with the given bytes, an error, or not at all
 * (an undefined body, which the check reads as the file missing).
 */
function deployedSite(bodies = {}) {
  const hits = [];
  const fetchFile = async (base, file) => {
    hits.push(`${base}/${file}`);
    const body = bodies[file];
    if (body === undefined) return { path: file, error: 'HTTP 404' };
    if (body instanceof Error) return { path: file, error: body.message };
    return { path: file, bytes: Buffer.from(body) };
  };
  return { fetchFile, hits };
}

const served = {
  'index.html': 'the page',
  'sw.js': 'the worker',
  'downloads/SHA256SUMS': 'hash  coopbook.apk',
};

/** Run main() against a stub site and capture everything it printed. */
async function run({ bodies = served, head: files = head, commit = COMMIT, run: runner, throws } = {}) {
  const site = deployedSite(bodies);
  const out = [];
  const err = [];
  const exit = [];
  const code = await main({
    base: SITE,
    run:
      runner ??
      (throws
        ? async () => {
            throw throws;
          }
        : (target) => checkDeploy(target, { head: files, commit, fetchFile: site.fetchFile })),
    log: (line) => out.push(line),
    error: (line) => err.push(line),
    setExitCode: (value) => exit.push(value),
  });
  return { code, out, err, exit, hits: site.hits };
}

describe('coopbook deploy outcome', () => {
  it('reads every file HEAD deploys, once each', async () => {
    const site = deployedSite(served);
    const outcome = await checkDeploy(SITE, {
      head,
      commit: COMMIT,
      fetchFile: site.fetchFile,
    });

    expect(outcome).toEqual({ kind: 'ready', commit: COMMIT, build: buildId(head) });
    expect(site.hits).toEqual([
      `${SITE}/index.html`,
      `${SITE}/sw.js`,
      `${SITE}/downloads/SHA256SUMS`,
    ]);
  });

  it('names the files that differ, not the ones that match', async () => {
    const site = deployedSite({ ...served, 'sw.js': 'the worker before' });
    const outcome = await checkDeploy(SITE, {
      head,
      commit: COMMIT,
      fetchFile: site.fetchFile,
    });

    expect(outcome).toMatchObject({ kind: 'drifted', commit: COMMIT, drifted: ['sw.js'] });
    expect(outcome.liveBuild).not.toBe(outcome.build);
    expect(outcome.liveBuild).toBe(
      buildId([
        { path: 'index.html', bytes: Buffer.from('the page') },
        { path: 'sw.js', bytes: Buffer.from('the worker before') },
        { path: 'downloads/SHA256SUMS', bytes: Buffer.from('hash  coopbook.apk') },
      ]),
    );
  });

  it('names the manifest when an older SHA256SUMS is served', async () => {
    const site = deployedSite({ ...served, 'downloads/SHA256SUMS': 'stale  coopbook.apk' });
    const outcome = await checkDeploy(SITE, {
      head,
      commit: COMMIT,
      fetchFile: site.fetchFile,
    });

    expect(outcome.drifted).toEqual(['downloads/SHA256SUMS']);
  });

  it('names every missing file with the reason it could not be read', async () => {
    const site = deployedSite({ 'index.html': 'the page', 'sw.js': new Error('fetch failed') });
    const outcome = await checkDeploy(SITE, {
      head,
      commit: COMMIT,
      fetchFile: site.fetchFile,
    });

    expect(outcome).toMatchObject({ kind: 'missing', commit: COMMIT });
    expect(outcome.missing).toEqual([
      { path: 'sw.js', message: 'fetch failed' },
      { path: 'downloads/SHA256SUMS', message: 'HTTP 404' },
    ]);
  });
});

describe('coopbook deploy report', () => {
  it('prints the OK line with the served commit and build, and no exit code', async () => {
    const { code, out, err, exit } = await run();

    expect(code).toBe(0);
    expect(out).toEqual([`OK ${SITE} serves HEAD ${COMMIT} (build ${buildId(head)}).`]);
    expect(err).toEqual([]);
    expect(exit).toEqual([]);
  });

  it('closes on a stale file with the two build IDs and a redeploy', async () => {
    const { code, out, err, exit } = await run({ bodies: { ...served, 'sw.js': 'older' } });

    const liveBuild = buildId([
      { path: 'index.html', bytes: Buffer.from('the page') },
      { path: 'sw.js', bytes: Buffer.from('older') },
      { path: 'downloads/SHA256SUMS', bytes: Buffer.from('hash  coopbook.apk') },
    ]);
    expect(code).toBe(1);
    expect(out).toEqual([]);
    expect(err).toEqual([
      `::error::${SITE} does not serve HEAD ${COMMIT}: sw.js differ ` +
        `(live build ${liveBuild}, expected ${buildId(head)}). Redeploy it.`,
    ]);
    expect(exit).toEqual([1]);
  });

  it('closes on a stale manifest with the path the download is checked against', async () => {
    const { err } = await run({
      bodies: { ...served, 'downloads/SHA256SUMS': '1.0.3  coopbook.apk' },
    });

    expect(err).toHaveLength(1);
    expect(err[0]).toContain('does not serve HEAD');
    expect(err[0]).toContain('downloads/SHA256SUMS differ');
    expect(err[0]).not.toContain('sw.js differ');
  });

  it('names each unserved file, then closes on the deploy that is missing', async () => {
    const { code, out, err, exit } = await run({
      bodies: { 'index.html': 'the page', 'sw.js': new Error('fetch failed') },
    });

    expect(code).toBe(1);
    expect(out).toEqual([]);
    expect(err).toEqual([
      `::error::${SITE}/sw.js: fetch failed`,
      `::error::${SITE}/downloads/SHA256SUMS: HTTP 404`,
      `\n${SITE} does not serve every file HEAD deploys. Deploy it from this commit.`,
    ]);
    expect(err.join('\n')).not.toContain('Redeploy it');
    expect(exit).toEqual([1]);
  });

  it('reports a check that blew up instead of a verdict', async () => {
    const { code, out, err, exit } = await run({
      throws: new Error('git show HEAD:apps/coopbook/sw.js failed'),
    });

    expect(code).toBe(1);
    expect(out).toEqual([]);
    expect(err).toEqual(['::error::git show HEAD:apps/coopbook/sw.js failed']);
    expect(exit).toEqual([1]);
  });

  it('names the outcome in one closing line, whatever the kind', () => {
    const ready = { kind: 'ready', commit: COMMIT, build: 'b'.repeat(16) };
    const drifted = { ...ready, kind: 'drifted', liveBuild: 'c'.repeat(16), drifted: ['sw.js'] };
    const missing = { ...ready, kind: 'missing', missing: [{ path: 'sw.js', message: 'HTTP 404' }] };

    expect(closingLine(SITE, ready)).toBe(`OK ${SITE} serves HEAD ${COMMIT} (build ${'b'.repeat(16)}).`);
    expect(closingLine(SITE, drifted)).toContain('sw.js differ');
    expect(closingLine(SITE, drifted)).toContain("Redeploy it.");
    expect(closingLine(SITE, missing)).toContain('does not serve every file');
    expect(() => report(SITE, missing, { log: () => {}, error: () => {} })).not.toThrow();
  });
});
