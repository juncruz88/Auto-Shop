#!/usr/bin/env node
/**
 * Fails when any checked vMAJOR.MINOR.PATCH tag is lightweight. Every release
 * tag must be annotated, like v1.0.0 to v1.0.2, so a hand-created tag cannot
 * slip in without a tagger and message.
 *
 *   node scripts/check-release-tag-annotated.mjs          newest v* tag
 *   node scripts/check-release-tag-annotated.mjs v1.0.1   newest tag and v1.0.1
 *
 * On a tag push the workflow passes the pushed tag too, so a lightweight
 * backport fails even when it is not the newest tag.
 *
 * Tags must be available: `git fetch --tags`, and in CI `fetch-depth: 0`.
 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { latestReleaseTag, releaseTagPattern } from './release-tags.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function fail(message) {
  console.error(`::error::${message}`);
  process.exitCode = 1;
}

function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

export function tagsToCheck(given, cwd) {
  return [...new Set([latestReleaseTag(cwd), ...given])];
}

export function annotatedTagCommit(tag, cwd) {
  if (!releaseTagPattern.test(tag)) {
    throw new Error(`Not a vMAJOR.MINOR.PATCH release tag: ${tag}`);
  }
  const objectType = git(['cat-file', '-t', `refs/tags/${tag}`], cwd);
  if (objectType !== 'tag') {
    throw new Error(
      `${tag} is ${objectType === 'commit' ? 'a lightweight' : `a ${objectType}`} tag, not an annotated tag. Recreate it with git tag -a ${tag} <sha> -m "Ridgeline Auto Shop ${tag.slice(1)}" and push it.`,
    );
  }
  return git(['rev-parse', `refs/tags/${tag}^{commit}`], cwd);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const tags = tagsToCheck(process.argv.slice(2).filter(Boolean), root);
    for (const tag of tags) {
      try {
        const commit = annotatedTagCommit(tag, root);
        console.log(`OK ${tag} is an annotated tag for ${commit.slice(0, 7)}.`);
      } catch (error) {
        fail(error instanceof Error ? error.message : String(error));
      }
    }
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }
}
