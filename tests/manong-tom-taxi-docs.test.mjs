import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { brokenCodeNames, brokenLinks, repoRoot } from './manong-tom-taxi-docs-guard.mjs';

const appDir = path.join(repoRoot, 'apps', 'manong-tom-taxi');
const docNames = ['README.md', 'RUNBOOK.md'];

describe('Manong Tom Taxi docs', () => {
  for (const docName of docNames) {
    it(`${docName} links only to files this branch ships`, () => {
      const docPath = path.join(appDir, docName);
      if (!existsSync(docPath)) return; // The branch does not ship this doc.
      expect(brokenLinks(docPath)).toEqual([]);
    });

    it(`${docName} names only files this branch ships in inline code`, () => {
      const docPath = path.join(appDir, docName);
      if (!existsSync(docPath)) return; // The branch does not ship this doc.
      expect(brokenCodeNames(docPath)).toEqual([]);
    });
  }
});
