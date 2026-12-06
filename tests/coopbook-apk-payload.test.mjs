/*
 * check:coopbook-apk-payload compares the page embedded in the committed APK
 * (assets/index.html) with downloads/coopbook.html. The APK is a zip, so the
 * parser is what decides what the installed app actually serves; these tests
 * pin that down against the shipped APK and the shipped page.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { compare, embeddedPage, ENTRY } from '../scripts/check-coopbook-apk-payload.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const apk = readFileSync(path.join(root, 'apps', 'coopbook', 'downloads', 'coopbook.apk'));
const page = readFileSync(path.join(root, 'downloads', 'coopbook.html'));

describe('coopbook APK payload guard', () => {
  it('compares the asset the build writes the page to', () => {
    expect(ENTRY).toBe('assets/index.html');
  });

  it('reads the shipped APK page as the shipped page', () => {
    expect(embeddedPage(apk).equals(page)).toBe(true);
  });

  it('accepts both copies of an APK that embeds the current page', () => {
    expect(compare('apps/coopbook/downloads/coopbook.apk', apk, page)).toBe(null);
  });

  it('reports an APK that embeds an older page', () => {
    expect(compare('downloads/coopbook.apk', apk, Buffer.from('the page as it is now'))).toMatch(
      /embeds a different page: assets\/index\.html inside it is \d+ bytes/,
    );
  });

  it('refuses a file that cannot be unpacked', () => {
    expect(compare('downloads/coopbook.apk', Buffer.from('not an apk'), page)).toMatch(
      /cannot be unpacked: not a zip file/,
    );
  });
});
