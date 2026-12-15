/*
 * Coopbook's downloads exist twice on purpose: the build writes downloads/ and
 * stage:coopbook-downloads copies them into apps/coopbook/downloads for the
 * deployed site. A rebuild that was never staged leaves the site handing out the
 * older file, so check:coopbook-download-copies compares the two copies.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BUILT, COPIES, STAGED, compare } from '../scripts/check-coopbook-download-copies.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('coopbook download copies', () => {
  it('covers both handed-out products', () => {
    expect(COPIES).toEqual(['coopbook.apk', 'coopbook.html']);
  });

  it('accepts copies with the same bytes', () => {
    expect(compare('coopbook.apk', Buffer.from('apk'), Buffer.from('apk'))).toBeNull();
  });

  it('accepts a product that is built in neither place', () => {
    expect(compare('coopbook.apk', null, null)).toBeNull();
  });

  it('names both sizes when the staged copy is stale', () => {
    const problem = compare('coopbook.html', Buffer.from('newer page'), Buffer.from('page'));
    expect(problem).toContain(`${STAGED}/coopbook.html`);
    expect(problem).toContain(`${BUILT}/coopbook.html`);
    expect(problem).toContain('4 bytes staged, 10 bytes built');
    expect(problem).toContain('npm run stage:coopbook-downloads');
  });

  it('fails a built file that was never staged', () => {
    expect(compare('coopbook.apk', Buffer.from('apk'), null)).toMatch(/never staged/);
  });

  it('fails a staged copy with nothing behind it', () => {
    expect(compare('coopbook.apk', null, Buffer.from('apk'))).toMatch(/no downloads\/coopbook\.apk/);
  });

  it('finds the tracked copies identical right now', () => {
    for (const name of COPIES) {
      const built = readFileSync(path.join(root, BUILT, name), { throwIfNoEntry: false }) ?? null;
      const staged = readFileSync(path.join(root, STAGED, name), { throwIfNoEntry: false }) ?? null;
      expect(compare(name, built, staged)).toBeNull();
    }
  });
});
