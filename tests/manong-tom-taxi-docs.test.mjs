import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const appDir = path.join(repoRoot, 'apps', 'manong-tom-taxi');
const docNames = ['README.md', 'RUNBOOK.md'];

const FILE_EXTENSIONS = [
  'md', 'mjs', 'js', 'ts', 'tsx', 'json', 'sql', 'sh', 'yml', 'yaml',
  'html', 'apk', 'keystore', 'webmanifest',
];

// Places the docs name for an input file or for build output, not files this
// repository ships. Keep this list short and explain each entry.
const OPTIONAL_INPUTS = new Set([
  // The build script also accepts the app at the project root.
  'manong_tom_taxi_cloud_v1_menu_fixed_v9.html',
]);

const LINK = /!?\[[^\]]*\]\(<?([^)\s>]+)>?(?:\s+["'][^"']*["'])?\)/g;
const CODE = /`([^`\n]+)`/g;

const withoutFences = (markdown) => markdown.replace(/```[\s\S]*?```/g, '\n');
const paragraphs = (markdown) => withoutFences(markdown).split(/\n{2,}/);

function linkedFile(docPath, target) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('//') || target.startsWith('#')) {
    return null;
  }
  const bare = decodeURI(target.split('#')[0].split('?')[0]);
  if (!bare) return null;
  return bare.startsWith('/')
    ? path.join(repoRoot, bare)
    : path.resolve(path.dirname(docPath), bare);
}

function namedFile(docPath, token) {
  const candidates = [
    path.resolve(path.dirname(docPath), token),
    path.resolve(repoRoot, token),
  ];
  return candidates.find((file) => existsSync(file)) ?? candidates[0];
}

function looksLikeFile(token) {
  if (!/^[\w.@+-][\w.@/-]*$/.test(token)) return false;
  if (token.endsWith('/') || token.includes('//')) return false;
  if (token.includes('/')) return true;
  const base = token.split('/').pop();
  return FILE_EXTENSIONS.some((extension) => base.endsWith(`.${extension}`) && base !== `.${extension}`);
}

function brokenLinks(docPath) {
  return [...withoutFences(readFileSync(docPath, 'utf8')).matchAll(LINK)]
    .map((match) => ({ target: match[1], file: linkedFile(docPath, match[1]) }))
    .filter(({ file }) => file !== null && !existsSync(file))
    .map(({ target, file }) => `${target} -> ${path.relative(repoRoot, file)}`);
}

function brokenCodeNames(docPath) {
  const broken = [];
  for (const paragraph of paragraphs(readFileSync(docPath, 'utf8'))) {
    // A doc may name a file that arrives with Stage 1; it is not shipped here.
    if (paragraph.includes('with Stage 1')) continue;
    for (const [, token] of paragraph.matchAll(CODE)) {
      if (!looksLikeFile(token) || OPTIONAL_INPUTS.has(token)) continue;
      const file = namedFile(docPath, token);
      if (!existsSync(file)) broken.push(`${token} -> ${path.relative(repoRoot, file)}`);
    }
  }
  return broken;
}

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
