import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readApkVersion } from '../scripts/apk-manifest.mjs';
import { APK_FILES, NOTES_FILE } from '../scripts/check-coopbook-apk-version.mjs';
import { coopbookTagProblems } from '../scripts/check-coopbook-tag.mjs';
import { releaseScope } from '../scripts/release-scope.mjs';

const notes = readFileSync(NOTES_FILE, 'utf8');
const shipped = APK_FILES.map((file) => ({ file, version: readApkVersion(readFileSync(file)) }));

const workflow = readFileSync('.github/workflows/build.yml', 'utf8');

describe('Coopbook tag guard', () => {
  it('accepts the shipped tag when the APK and the notes carry its version', () => {
    expect(
      coopbookTagProblems({ tag: 'v1.0.4', subject: 'Coopbook 1.0.4', notes, apks: shipped }),
    ).toEqual([]);
  });

  it('fails a tag whose APK and notes are still at the previous version', () => {
    const problems = coopbookTagProblems({
      tag: 'v1.0.5',
      subject: 'Coopbook 1.0.5',
      notes,
      apks: shipped,
    });

    expect(problems).toHaveLength(3);
    expect(problems.join('\n')).toContain(`${NOTES_FILE} announces 1.0.4 (1000004)`);
    for (const file of APK_FILES) {
      expect(problems.join('\n')).toContain(`${file} is 1.0.4 (1000004)`);
    }
  });

  it('fails an annotation that names a different version than the tag', () => {
    const problems = coopbookTagProblems({
      tag: 'v1.0.4',
      subject: 'Coopbook 1.0.3',
      notes,
      apks: shipped,
    });

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('git tag -a v1.0.4');
  });

  it('leaves a Ridgeline tag alone', () => {
    expect(
      coopbookTagProblems({
        tag: 'v1.0.17',
        subject: 'Ridgeline Auto Shop 1.0.17',
        notes,
        apks: shipped,
      }),
    ).toEqual([]);
  });

  it('fails when no Coopbook APK is tracked', () => {
    expect(
      coopbookTagProblems({ tag: 'v1.0.4', subject: 'Coopbook 1.0.4', notes, apks: [] }),
    ).toEqual(['no Coopbook APK is tracked, so v1.0.4 has no APK to release.']);
  });

  it('fails when a tracked APK cannot be read', () => {
    const problems = coopbookTagProblems({
      tag: 'v1.0.4',
      subject: 'Coopbook 1.0.4',
      notes,
      apks: [{ file: 'downloads/coopbook.apk', version: null }],
    });

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('cannot be read as an APK');
  });
});

describe('release scope', () => {
  it('publishes for a tag whose annotation names Ridgeline', () => {
    expect(releaseScope('refs/tags/v1.0.17', 'Ridgeline Auto Shop 1.0.17')).toEqual({
      publish: true,
    });
  });

  it('skips a tag whose annotation names Coopbook', () => {
    const scope = releaseScope('refs/tags/v1.0.4', 'Coopbook 1.0.4');

    expect(scope.publish).toBe(false);
    expect(scope.notice).toContain('the tag names Coopbook');
  });

  it('publishes for a branch push, which no release job runs from', () => {
    expect(releaseScope('refs/heads/main', '')).toEqual({ publish: true });
  });

  it('fails a tag whose annotation names neither app, instead of publishing Ridgeline files', () => {
    expect(() => releaseScope('refs/tags/v1.0.5', 'coopbook 1.0.5')).toThrow(/names neither/);
    expect(() => releaseScope('refs/tags/v1.0.5', '')).toThrow(/no message/);
    expect(() => releaseScope('refs/tags/v1.0.5', 'Release 1.0.5')).toThrow(/names neither/);
  });

  it('fails an annotation that names a different version than the tag', () => {
    expect(() => releaseScope('refs/tags/v1.0.17', 'Ridgeline Auto Shop 1.0.16')).toThrow(
      /but v1\.0\.17 is version 1\.0\.17.*Ridgeline Auto Shop 1\.0\.17/,
    );
    expect(() => releaseScope('refs/tags/v1.0.4', 'Coopbook 1.0.3')).toThrow(/Coopbook 1\.0\.4/);
  });

  it('fails an annotation with text after the version, rather than publishing it', () => {
    expect(() => releaseScope('refs/tags/v1.0.17', 'Ridgeline Auto Shop 1.0.17 hotfix')).toThrow(
      /Recreate it with git tag -a v1\.0\.17/,
    );
  });

  it('is the decision the workflow runs, not an inline shell copy', () => {
    expect(workflow).toContain('node scripts/release-scope.mjs');
    expect(workflow).toContain('node scripts/check-coopbook-tag.mjs');
  });
});
