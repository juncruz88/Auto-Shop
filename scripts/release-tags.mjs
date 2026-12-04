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
