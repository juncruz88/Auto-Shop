#!/usr/bin/env node
/**
 * Decides whether a pushed ref may publish Ridgeline artifacts. Both apps use
 * vMAJOR.MINOR.PATCH tags, so the tag name cannot say which app it releases;
 * the annotation does. Only a tag whose annotation names Ridgeline publishes.
 * One that names Coopbook is skipped, because Coopbook is published from the
 * Coopbook branch. One that names neither is a mistyped annotation and fails
 * the run, so it cannot attach Ridgeline files to another app's version.
 *
 *   node scripts/release-scope.mjs refs/tags/v1.0.17 "Ridgeline Auto Shop 1.0.17"
 *   node scripts/release-scope.mjs refs/heads/main ""
 *
 * Prints `true` or `false` for $GITHUB_OUTPUT, and any reason to stderr.
 */
import { pathToFileURL } from 'node:url';

export const RIDGELINE = 'Ridgeline';
export const COOPBOOK = 'Coopbook';

/**
 * `true` publishes Ridgeline artifacts, `false` skips the release, and a throw
 * fails the run. Any ref that is not a tag publishes, because only a tag
 * release job is gated on it.
 */
export function releaseScope(ref, subject) {
  if (!ref.startsWith('refs/tags/')) {
    return { publish: true };
  }

  const tag = ref.slice('refs/tags/'.length);
  const annotation = (subject ?? '').trim();

  if (annotation.startsWith(RIDGELINE)) {
    return { publish: true };
  }

  if (annotation.startsWith(COOPBOOK)) {
    return {
      publish: false,
      notice: `Skipping the Ridgeline release for ${tag}: the tag names Coopbook, which is published from the Coopbook branch.`,
    };
  }

  throw new Error(
    `the annotation of ${tag} reads "${annotation || '(no message)'}", which names neither ${RIDGELINE} nor ` +
      `${COOPBOOK}. Recreate the tag with git tag -a ${tag} <sha> -m "${RIDGELINE} Auto Shop ${tag.slice(1)}" ` +
      `(or "${COOPBOOK} ${tag.slice(1)}") so it says which app it releases; nothing was published.`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [ref = '', subject = ''] = process.argv.slice(2);
  try {
    const { publish, notice } = releaseScope(ref, subject);
    if (notice) console.error(notice);
    console.log(publish ? 'true' : 'false');
  } catch (error) {
    console.error(`::error::${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
