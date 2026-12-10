/*
 * check:coopbook-apk-payload compares the payload assets embedded in the
 * committed APK (assets/index.html and assets/download-hook.js) with the files
 * the build copies them from. The APK is a zip, so the parser is what decides
 * what the installed app actually serves; these tests pin that down against the
 * shipped APK and the shipped sources.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { compare, embeddedAsset, HOOK, PAGE, PAYLOADS } from '../scripts/check-coopbook-apk-payload.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const apk = readFileSync(path.join(root, 'apps', 'coopbook', 'downloads', 'coopbook.apk'));
const page = readFileSync(path.join(root, 'downloads', 'coopbook.html'));
const hook = readFileSync(path.join(root, 'android-apk-coopbook', 'assets', 'download-hook.js'));

const sources = (overrides = {}) => ({ [PAGE]: page, [HOOK]: hook, ...overrides });

describe('coopbook APK payload guard', () => {
  it('compares every asset the build copies in', () => {
    expect(PAYLOADS).toEqual([
      { source: PAGE, entry: 'assets/index.html' },
      { source: HOOK, entry: 'assets/download-hook.js' },
    ]);
  });

  it('reads the shipped APK page and hook as the shipped sources', () => {
    expect(embeddedAsset(apk, 'assets/index.html').equals(page)).toBe(true);
    expect(embeddedAsset(apk, 'assets/download-hook.js').equals(hook)).toBe(true);
  });

  it('accepts both copies of an APK that embeds the current payloads', () => {
    expect(compare('apps/coopbook/downloads/coopbook.apk', apk, sources())).toEqual([]);
    expect(compare('downloads/coopbook.apk', apk, sources())).toEqual([]);
  });

  it('reports an APK that embeds an older page', () => {
    const problems = compare('downloads/coopbook.apk', apk, sources({ [PAGE]: Buffer.from('the page as it is now') }));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/embeds a different assets\/index\.html: assets\/index\.html inside it is \d+ bytes/);
  });

  it('reports an APK that embeds an older download hook', () => {
    const problems = compare('downloads/coopbook.apk', apk, sources({ [HOOK]: Buffer.from('the hook as it is now') }));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(
      /embeds a different assets\/download-hook\.js: assets\/download-hook\.js inside it is \d+ bytes, but android-apk-coopbook\/assets\/download-hook\.js is \d+ bytes/,
    );
  });

  it('reports both mismatches in one APK', () => {
    const problems = compare(
      'downloads/coopbook.apk',
      apk,
      sources({ [PAGE]: Buffer.from('new page'), [HOOK]: Buffer.from('new hook') }),
    );
    expect(problems).toHaveLength(2);
  });

  it('refuses a file that cannot be unpacked', () => {
    const problems = compare('downloads/coopbook.apk', Buffer.from('not an apk'), sources());
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/cannot be unpacked: not a zip file/);
  });
});
