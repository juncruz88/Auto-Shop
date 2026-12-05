/*
 * Coopbook's offline shell: a device can keep the old app.js from its browser
 * cache after a deploy. The worker must revalidate its network fetches, and the
 * page must load app.js without a version query, so the script version lives
 * only in the worker cache name. These tests read the shipped files, so either
 * half cannot silently regress without a failing test.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const appDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'apps', 'coopbook');
const worker = readFileSync(path.join(appDir, 'sw.js'), 'utf8');
const page = readFileSync(path.join(appDir, 'index.html'), 'utf8');

/** The worker source from the first `start` marker up to the next `end` one. */
function between(start, end) {
  const from = worker.indexOf(start);
  expect(from, `sw.js no longer has ${start}`).toBeGreaterThan(-1);
  const to = worker.indexOf(end, from + start.length);
  expect(to, `sw.js no longer closes ${start}`).toBeGreaterThan(from);
  return worker.slice(from, to);
}

describe('coopbook offline script refresh', () => {
  it('revalidates the script instead of replaying the browser cache', () => {
    expect(worker).toMatch(/fetch\(request,\s*\{\s*cache:\s*'no-cache'\s*\}\)/);
  });

  it('loads app.js without a version query of its own', () => {
    const script = page.match(/<script\b[^>]*\bsrc="([^"]*app\.js[^"]*)"/);
    expect(script, 'index.html no longer loads app.js').not.toBeNull();
    expect(script[1]).toBe('app.js');
  });

  it('drops the cache left by older versions on activate', () => {
    const activate = between("addEventListener('activate'", "});\n\nself.addEventListener");
    expect(activate).toMatch(/key !== CACHE/);
    expect(activate).toMatch(/key\.startsWith\('coopbook-'\)/);
    expect(activate).toMatch(/caches\.delete\(key\)/);
  });

  it('prefetches app.js for the offline shell', () => {
    expect(between('const SHELL = [', '];')).toContain("'./app.js'");
  });
});
