/*
 * The Coopbook deploy check hashes the files sw.js prefetches, so the build ID
 * moves with any deployed byte or name, and the file list comes from the worker
 * itself rather than a second copy of it. scripts/check-coopbook-deploy.mjs
 * holds both rules.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  DOWNLOAD_FILES,
  buildId,
  deployedFiles,
  deployedPaths,
  shellFiles,
} from '../scripts/check-coopbook-deploy.mjs';

const appDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'apps', 'coopbook');
const worker = readFileSync(path.join(appDir, 'sw.js'), 'utf8');

const files = (...names) =>
  names.map((name) => ({ path: name, bytes: Buffer.from(`bytes of ${name}`) }));

describe('coopbook deploy build ID', () => {
  it('reads the shell list from the shipped worker', () => {
    expect(shellFiles(worker)).toEqual([
      'index.html',
      'styles.css',
      'app.js',
      'manifest.webmanifest',
      'icon.svg',
      'RELEASE-NOTES.md',
    ]);
  });

  it('names the page once for ./ and ./index.html', () => {
    expect(shellFiles("const SHELL = ['./', './index.html', './app.js'];")).toEqual([
      'index.html',
      'app.js',
    ]);
  });

  it('compares the worker itself as well as its shell', () => {
    expect(deployedFiles(worker)).toEqual([
      'index.html',
      'styles.css',
      'app.js',
      'manifest.webmanifest',
      'icon.svg',
      'RELEASE-NOTES.md',
      'sw.js',
    ]);
    expect(deployedFiles(worker).filter((file) => file === 'sw.js')).toHaveLength(1);
  });

  it('compares the downloads and their manifest as well', () => {
    expect(DOWNLOAD_FILES).toEqual(['SHA256SUMS', 'coopbook.apk', 'coopbook.html']);
    expect(deployedPaths(worker)).toEqual([
      'index.html',
      'styles.css',
      'app.js',
      'manifest.webmanifest',
      'icon.svg',
      'RELEASE-NOTES.md',
      'sw.js',
      'downloads/SHA256SUMS',
      'downloads/coopbook.apk',
      'downloads/coopbook.html',
    ]);
  });

  it('refuses a worker with no shell list', () => {
    expect(() => shellFiles("const CACHE = 'coopbook-v4';")).toThrow(/SHELL/);
    expect(() => deployedFiles("const CACHE = 'coopbook-v4';")).toThrow(/SHELL/);
    expect(() => deployedFiles("const SHELL = [];")).toThrow(/no \.\/ files/);
  });

  it('keeps the same ID for the same files', () => {
    expect(buildId(files('app.js', 'styles.css'))).toBe(buildId(files('app.js', 'styles.css')));
    expect(buildId([])).toBe(buildId([]));
  });

  it('moves the ID with a deployed byte', () => {
    const edited = [{ path: 'app.js', bytes: Buffer.from('bytes of app.js\n') }];
    expect(buildId(edited)).not.toBe(buildId(files('app.js')));
  });

  it('moves the ID with a renamed file', () => {
    expect(buildId(files('app.js'))).not.toBe(buildId(files('app.ts')));
  });
});
