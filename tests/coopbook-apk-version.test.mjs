/*
 * check:coopbook-apk-version compares the committed APK's versionName and
 * versionCode with the newest release-notes entry. The notes are read as text,
 * so the parser is what decides which release is current; these tests pin that
 * down against the shipped notes and the shipped APK.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { readApkVersion } from '../scripts/apk-manifest.mjs';
import { latestRelease } from '../scripts/check-coopbook-apk-version.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const notes = readFileSync(path.join(root, 'apps', 'coopbook', 'RELEASE-NOTES.md'), 'utf8');
const apk = readFileSync(path.join(root, 'apps', 'coopbook', 'downloads', 'coopbook.apk'));

describe('coopbook APK version guard', () => {
  it('reads the newest release from the shipped notes', () => {
    expect(latestRelease(notes)).toEqual({ name: '1.0.4', code: 1000004 });
  });

  it('takes the first entry, because the notes are newest first', () => {
    const newer = '# Notes\n\n## 1.0.6\n\nFixes.\n(1.0.6 / 1000006)\n\n## 1.0.5\n\n(1.0.5 / 1000005)\n';
    expect(latestRelease(newer)).toEqual({ name: '1.0.6', code: 1000006 });
  });

  it('refuses notes without a release heading', () => {
    expect(() => latestRelease('# Notes\n\nNothing yet.\n')).toThrow(/no "## MAJOR\.MINOR\.PATCH"/);
  });

  it('refuses an entry that does not state its version code', () => {
    expect(() => latestRelease('# Notes\n\n## 1.0.5\n\nFixes.\n')).toThrow(/does not state its version code/);
  });

  it('reads the shipped APK version from its compiled manifest', () => {
    expect(readApkVersion(apk)).toEqual({ versionName: '1.0.4', versionCode: 1000004 });
  });
});
