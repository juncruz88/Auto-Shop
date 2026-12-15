import { execFileSync } from 'node:child_process';

export const releaseTagPattern = /^v\d+\.\d+\.\d+$/;

// The newest tag by version, not by creation date, so a backported patch wins.
export function latestReleaseTag(cwd) {
  let tags;
  try {
    tags = execFileSync('git', ['tag', '--list', 'v*'], { cwd, encoding: 'utf8' })
      .split('\n')
      .map((tag) => tag.trim())
      .filter((tag) => releaseTagPattern.test(tag));
  } catch (error) {
    throw new Error(
      `Could not list git tags: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (tags.length === 0) {
    throw new Error('No vMAJOR.MINOR.PATCH tags found. Fetch tags first (git fetch --tags).');
  }
  const numeric = (tag) => tag.slice(1).split('.').map(Number);
  tags.sort((a, b) => {
    const [a1, a2, a3] = numeric(a);
    const [b1, b2, b3] = numeric(b);
    return b1 - a1 || b2 - a2 || b3 - a3;
  });
  return tags[0];
}

/** What a tag ref points at: `tag` for an annotated tag, `commit` for a lightweight one. */
export function tagObjectType(tag, cwd) {
  return execFileSync('git', ['cat-file', '-t', `refs/tags/${tag}`], { cwd, encoding: 'utf8' }).trim();
}

/**
 * The annotation subject of an annotated tag, which is what says which app and
 * version a tag releases. A lightweight tag has no annotation: git answers with
 * the commit's message instead, so it is refused rather than read.
 */
export function tagAnnotation(tag, cwd) {
  const objectType = tagObjectType(tag, cwd);
  if (objectType !== 'tag') {
    throw new Error(
      `${tag} is ${objectType === 'commit' ? 'a lightweight' : `a ${objectType}`} tag, not an annotated tag, ` +
        `so it has no annotation to read. Recreate it with git tag -a ${tag} <sha> -m "Ridgeline Auto Shop ` +
        `${tag.replace(/^v/, '')}" (or "Coopbook ${tag.replace(/^v/, '')}").`,
    );
  }
  return execFileSync('git', ['for-each-ref', '--format=%(contents:subject)', `refs/tags/${tag}`], {
    cwd,
    encoding: 'utf8',
  }).trim();
}
