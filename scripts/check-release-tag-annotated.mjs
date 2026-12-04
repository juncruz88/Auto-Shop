#!/usr/bin/env node
/**
 * Fails when the newest vMAJOR.MINOR.PATCH tag is lightweight. Every release
 * tag must be annotated, like v1.0.0 to v1.0.2, so a hand-created tag cannot
 * slip in without a tagger and message.
 *
 *   node scripts/check-release-tag-annotated.mjs          newest v* tag
 *   node scripts/check-release-tag-annotated.mjs v1.0.17  a specific tag
 *
 * Tags must be available: `git fetch --tags`, and in CI `fetch-depth: 0`.
 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { latestReleaseTag, releaseTagPattern } from './release-tags.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function fail(message) {
  console.error(`::error::${message}`);
  process.exitCode = 1;
}

function git(args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
}

try {
  const tag = process.argv[2] ?? latestReleaseTag(root);
  if (!releaseTagPattern.test(tag)) {
    throw new Error(`Not a vMAJOR.MINOR.PATCH release tag: ${tag}`);
  }
  const objectType = git(['cat-file', '-t', `refs/tags/${tag}`]);
  if (objectType !== 'tag') {
    fail(
      `${tag} is ${objectType === 'commit' ? 'a lightweight' : `a ${objectType}`} tag, not an annotated tag. Recreate it with git tag -a ${tag} <sha> -m "Ridgeline Auto Shop ${tag.slice(1)}" and push it.`,
    );
  } else {
    const commit = git(['rev-parse', `refs/tags/${tag}^{commit}`]);
    console.log(`OK ${tag} is an annotated tag for ${commit.slice(0, 7)}.`);
  }
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
