/*
 * The site hands out apps/coopbook/downloads/SHA256SUMS so someone can check a
 * download, so the manifest has to describe the files actually staged beside
 * it. check:coopbook-sha256sums compares each digest with the file, catches a
 * download staged without a checksum, and refuses a name that is not a
 * handed-out download.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  MANIFEST,
  PRODUCTS,
  STAGED,
  sha256,
  sumsProblems,
} from '../scripts/check-coopbook-sha256sums.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const staged = path.join(root, STAGED);

function tracked() {
  const manifest = readFileSync(path.join(staged, MANIFEST), 'utf8');
  const files = new Map(
    PRODUCTS.map((name) => [name, readFileSync(path.join(staged, name), { throwIfNoEntry: false }) ?? null]),
  );
  return { manifest, files };
}

const page = Buffer.from('<html>coopbook</html>');
const apk = Buffer.from('PK\u0003\u0004apk');

describe('coopbook SHA256SUMS', () => {
  it('passes on the manifest committed in the staged folder', () => {
    expect(sumsProblems(tracked())).toEqual([]);
  });

  it('accepts a manifest that describes both downloads', () => {
    const manifest = `${sha256(page)}  coopbook.html\n${sha256(apk)}  coopbook.apk\n`;
    const files = new Map([
      ['coopbook.apk', apk],
      ['coopbook.html', page],
    ]);
    expect(sumsProblems({ manifest, files })).toEqual([]);
  });

  it('accepts a withheld APK that is not listed', () => {
    const manifest = `${sha256(page)}  coopbook.html\n`;
    const files = new Map([
      ['coopbook.apk', null],
      ['coopbook.html', page],
    ]);
    expect(sumsProblems({ manifest, files })).toEqual([]);
  });

  it('catches a digest that does not match the staged file', () => {
    const manifest = `${'0'.repeat(64)}  coopbook.html\n`;
    const files = new Map([
      ['coopbook.apk', null],
      ['coopbook.html', page],
    ]);
    expect(sumsProblems({ manifest, files })).toEqual([
      expect.stringContaining(`coopbook.html is listed as ${'0'.repeat(64)} but hashes to ${sha256(page)}`),
    ]);
  });

  it('catches a listed download that is not staged', () => {
    const manifest = `${sha256(apk)}  coopbook.apk\n${sha256(page)}  coopbook.html\n`;
    const files = new Map([
      ['coopbook.apk', null],
      ['coopbook.html', page],
    ]);
    expect(sumsProblems({ manifest, files })).toEqual([
      expect.stringContaining('coopbook.apk is listed but is not staged beside the manifest'),
    ]);
  });

  it('catches a staged download with no checksum', () => {
    const manifest = `${sha256(page)}  coopbook.html\n`;
    const files = new Map([
      ['coopbook.apk', apk],
      ['coopbook.html', page],
    ]);
    expect(sumsProblems({ manifest, files })).toEqual([
      expect.stringContaining('coopbook.apk is staged but not listed'),
    ]);
  });

  it('catches a name that is not a handed-out download', () => {
    const manifest = `${sha256(page)}  coopbook.html\n${sha256(apk)}  coopbook.apk\n${sha256(apk)}  app.js\n`;
    const files = new Map([
      ['coopbook.apk', apk],
      ['coopbook.html', page],
    ]);
    expect(sumsProblems({ manifest, files })).toEqual([
      expect.stringContaining('app.js is listed but is not a handed-out download'),
    ]);
  });

  it('catches a malformed and a duplicated line', () => {
    const manifest = `not a checksum  coopbook.html\n${sha256(page)}  coopbook.html\n${sha256(page)}  coopbook.html\n`;
    const files = new Map([
      ['coopbook.apk', null],
      ['coopbook.html', page],
    ]);
    const problems = sumsProblems({ manifest, files });
    expect(problems).toEqual([
      expect.stringContaining('line 1 is not "<sha256>  <name>"'),
      expect.stringContaining('coopbook.html is listed twice'),
    ]);
  });

  it('catches a missing manifest', () => {
    expect(sumsProblems({ manifest: null, files: new Map() })).toEqual([
      expect.stringContaining('the staged manifest is missing'),
    ]);
  });
});
