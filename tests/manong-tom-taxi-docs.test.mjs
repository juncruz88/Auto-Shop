import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const appDir = path.join(repoRoot, 'apps', 'manong-tom-taxi');
const docNames = ['README.md', 'RUNBOOK.md'];

// Inline Markdown links and images: [text](target) and ![alt](target "title").
const LINK = /!?\[[^\]]*\]\(<?([^)\s>]+)>?(?:\s+["'][^"']*["'])?\)/g;

function linkedTargets(markdown) {
  return [...markdown.matchAll(LINK)].map((match) => match[1]);
}

function fileFor(docPath, target) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('//') || target.startsWith('#')) {
    return null;
  }
  const bare = decodeURI(target.split('#')[0].split('?')[0]);
  if (!bare) return null;
  return bare.startsWith('/')
    ? path.join(repoRoot, bare)
    : path.resolve(path.dirname(docPath), bare);
}

describe('Manong Tom Taxi docs', () => {
  for (const docName of docNames) {
    it(`${docName} links only to files this branch ships`, () => {
      const docPath = path.join(appDir, docName);
      if (!existsSync(docPath)) return; // The branch does not ship this doc.

      const broken = linkedTargets(readFileSync(docPath, 'utf8'))
        .map((target) => ({ target, file: fileFor(docPath, target) }))
        .filter(({ file }) => file !== null && !existsSync(file))
        .map(({ target, file }) => `${target} -> ${path.relative(repoRoot, file)}`);

      expect(broken).toEqual([]);
    });
  }
});
