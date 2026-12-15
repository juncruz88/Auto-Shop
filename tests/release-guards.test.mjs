import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { versionStatus } from '../scripts/check-download-version.mjs';
import { annotatedTagCommit, tagsToCheck } from '../scripts/check-release-tag-annotated.mjs';
import { latestReleaseTag, tagAnnotation, tagObjectType } from '../scripts/release-tags.mjs';

let repo;

function git(...args) {
  return execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
}

beforeAll(async () => {
  repo = await mkdtemp(path.join(os.tmpdir(), 'release-tags-'));
  git('init', '-q');
  git('config', 'user.name', 'Release guard test');
  git('config', 'user.email', 'release-guard@example.com');
  git('config', 'commit.gpgsign', 'false');
  await writeFile(path.join(repo, 'file.txt'), 'one\n');
  git('add', 'file.txt');
  git('commit', '-qm', 'one');
  git('tag', '-a', 'v1.0.2', '-m', 'Ridgeline Auto Shop 1.0.2');
  git('tag', 'v1.0.1');
});

afterAll(async () => {
  if (repo) await rm(repo, { recursive: true, force: true });
});

describe('release tag annotation guard', () => {
  it('finds the newest release tag', () => {
    expect(latestReleaseTag(repo)).toBe('v1.0.2');
  });

  it('checks the newest tag and a pushed backport tag', () => {
    expect(tagsToCheck(['v1.0.1'], repo)).toEqual(['v1.0.2', 'v1.0.1']);
    expect(tagsToCheck(['v1.0.2'], repo)).toEqual(['v1.0.2']);
  });

  it('accepts an annotated tag and resolves its commit', () => {
    expect(annotatedTagCommit('v1.0.2', repo)).toBe(git('rev-parse', 'HEAD'));
  });

  it('rejects a lightweight backport even when it is not the newest tag', () => {
    expect(() => annotatedTagCommit('v1.0.1', repo)).toThrow(/lightweight/);
  });
});

describe('tag annotation reader', () => {
  it('reads an annotated tag’s own message', () => {
    expect(tagObjectType('v1.0.2', repo)).toBe('tag');
    expect(tagAnnotation('v1.0.2', repo)).toBe('Ridgeline Auto Shop 1.0.2');
  });

  it('refuses a lightweight tag instead of handing back the commit message', () => {
    expect(tagObjectType('v1.0.1', repo)).toBe('commit');
    expect(() => tagAnnotation('v1.0.1', repo)).toThrow(/not an annotated tag/);
  });
});

describe('tracked APK version guard', () => {
  const expected = { name: '1.0.17', code: 1000017 };
  const apk = (versionName, versionCode) => ({ versionName, versionCode });

  it('accepts the matching version', () => {
    expect(versionStatus(apk('1.0.17', 1000017), expected, false)).toBe('match');
  });

  it('accepts an older APK in the pull request guard', () => {
    expect(versionStatus(apk('1.0.16', 1000016), expected, true)).toBe('older');
  });

  it('rejects an older APK in the merge guard', () => {
    expect(versionStatus(apk('1.0.16', 1000016), expected, false)).toBe('mismatch');
  });

  it('rejects a version newer than the tag even for pull requests', () => {
    expect(versionStatus(apk('1.0.18', 1000018), expected, true)).toBe('mismatch');
  });

  it('rejects a mismatched version code', () => {
    expect(versionStatus(apk('1.0.17', 1000016), expected, true)).toBe('mismatch');
  });
});
