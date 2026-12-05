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
import { offlineRefreshProblems } from '../scripts/check-coopbook-offline.mjs';

const appDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'apps', 'coopbook');
const worker = readFileSync(path.join(appDir, 'sw.js'), 'utf8');
const page = readFileSync(path.join(appDir, 'index.html'), 'utf8');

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
