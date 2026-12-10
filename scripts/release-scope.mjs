#!/usr/bin/env node
/**
 * Decides whether a pushed ref may publish Ridgeline artifacts. Both apps use
 * vMAJOR.MINOR.PATCH tags, so the tag name cannot say which app it releases;
 * the annotation does, and it must name the tag's own version. Only a tag
 * annotated `Ridgeline Auto Shop <version>` publishes. One annotated
 * `Coopbook <version>` is skipped, because Coopbook is published from the
 * Coopbook branch. Anything else — the wrong app, a stale version, no
 * annotation at all, or a lightweight tag — is a mistake and fails the run, so
 * it cannot attach Ridgeline files to another version.
 *
 *   node scripts/release-scope.mjs refs/tags/v1.0.17
 *   node scripts/release-scope.mjs refs/heads/main
 *
 * Prints `true` or `false` for $GITHUB_OUTPUT, and any reason to stderr.
 */
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tagAnnotation } from './release-tags.mjs';
import { versionFromTag } from './release-version.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const RIDGELINE = 'Ridgeline';
export const COOPBOOK = 'Coopbook';

/** The one annotation each app's tag for `version` may carry. */
export function expectedAnnotation(app, version) {
  return app === RIDGELINE ? `${RIDGELINE} Auto Shop ${version}` : `${COOPBOOK} ${version}`;
}

function recreate(tag, app, version) {
  return `Recreate it with git tag -a ${tag} <sha> -m "${expectedAnnotation(app, version)}".`;
}

/**
 * `true` publishes Ridgeline artifacts, `false` skips the release, and a throw
 * fails the run with the tag's own annotation, which the caller reads.
 */
export function releaseScope(ref, subject) {
  if (!ref.startsWith('refs/tags/')) {
    return { publish: true };
  }

  const tag = ref.slice('refs/tags/'.length);
  const { name } = versionFromTag(tag);
  const annotation = (subject ?? '').trim();

  if (annotation === expectedAnnotation(RIDGELINE, name)) {
    return { publish: true };
  }

  if (annotation === expectedAnnotation(COOPBOOK, name)) {
    return {
      publish: false,
      notice: `Skipping the Ridgeline release for ${tag}: the tag names Coopbook, which is published from the Coopbook branch.`,
    };
  }

  if (annotation.startsWith(RIDGELINE) || annotation.startsWith(COOPBOOK)) {
    const app = annotation.startsWith(RIDGELINE) ? RIDGELINE : COOPBOOK;
    throw new Error(
      `the annotation of ${tag} reads "${annotation}", but ${tag} is version ${name}. ${recreate(tag, app, name)}`,
    );
  }

  throw new Error(
    `the annotation of ${tag} reads "${annotation || '(no message)'}", which names neither ${RIDGELINE} nor ` +
      `${COOPBOOK}. ${recreate(tag, RIDGELINE, name)} Or annotate it "${expectedAnnotation(COOPBOOK, name)}" ` +
      `if it releases Coopbook; nothing was published.`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [ref = ''] = process.argv.slice(2);
  try {
    const subject = ref.startsWith('refs/tags/')
      ? tagAnnotation(ref.slice('refs/tags/'.length), root)
      : '';
    const { publish, notice } = releaseScope(ref, subject);
    if (notice) console.error(notice);
    console.log(publish ? 'true' : 'false');
  } catch (error) {
    console.error(`::error::${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
