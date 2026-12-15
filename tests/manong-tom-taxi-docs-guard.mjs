// The scan behind the Manong Tom Taxi docs guard, shared with its self-test.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const repoRoot = fileURLToPath(new URL('..', import.meta.url));

export const FILE_EXTENSIONS = [
  'md', 'mjs', 'js', 'ts', 'tsx', 'json', 'sql', 'sh', 'yml', 'yaml',
  'html', 'apk', 'keystore', 'webmanifest',
];

// Places the docs name for an input file or for build output, not files this
// repository ships. Keep this list short and explain each entry.
export const OPTIONAL_INPUTS = new Set([
  // The build script also accepts the app at the project root.
  'manong_tom_taxi_cloud_v1_menu_fixed_v9.html',
]);

const LINK = /!?\[[^\]]*\]\(<?([^)\s>]+)>?(?:\s+["'][^"']*["'])?\)/g;
const CODE = /`([^`\n]+)`/g;

export const withoutFences = (markdown) => markdown.replace(/```[\s\S]*?```/g, '\n');
export const paragraphs = (markdown) => withoutFences(markdown).split(/\n{2,}/);

// The sentence around a position, ignoring the dots inside the inline code
// (file names such as `x.test.mjs` end in dots that are not sentence ends).
export function sentenceAround(text, index) {
  const masked = text.replace(/`[^`\n]*`/g, (code) => 'x'.repeat(code.length));
  let start = 0;
  for (let i = 0; i < index; i += 1) {
    if (/[.!?]/.test(masked[i]) && /\s/.test(masked[i + 1] ?? '')) start = i + 1;
  }
  let end = text.length;
  for (let i = index; i < masked.length; i += 1) {
    if (/[.!?]/.test(masked[i]) && /\s/.test(masked[i + 1] ?? '')) {
      end = i + 1;
      break;
    }
  }
  return text.slice(start, end);
}

function linkedFile(docPath, target, root) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('//') || target.startsWith('#')) {
    return null;
  }
  const bare = decodeURI(target.split('#')[0].split('?')[0]);
  if (!bare) return null;
  return bare.startsWith('/')
    ? path.join(root, bare)
    : path.resolve(path.dirname(docPath), bare);
}

function namedFile(docPath, token, root) {
  const candidates = [
    path.resolve(path.dirname(docPath), token),
    path.resolve(root, token),
  ];
  return candidates.find((file) => existsSync(file)) ?? candidates[0];
}

export function looksLikeFile(token) {
  if (!/^[\w.@+-][\w.@/-]*$/.test(token)) return false;
  if (token.endsWith('/') || token.includes('//')) return false;
  if (token.includes('/')) return true;
  const base = token.split('/').pop();
  return FILE_EXTENSIONS.some((extension) => base.endsWith(`.${extension}`) && base !== `.${extension}`);
}

export function brokenLinks(docPath, root = repoRoot) {
  return [...withoutFences(readFileSync(docPath, 'utf8')).matchAll(LINK)]
    .map((match) => ({ target: match[1], file: linkedFile(docPath, match[1], root) }))
    .filter(({ file }) => file !== null && !existsSync(file))
    .map(({ target, file }) => `${target} -> ${path.relative(root, file)}`);
}

export function brokenCodeNames(docPath, root = repoRoot) {
  const broken = [];
  for (const paragraph of paragraphs(readFileSync(docPath, 'utf8'))) {
    for (const match of paragraph.matchAll(CODE)) {
      const token = match[1];
      if (!looksLikeFile(token) || OPTIONAL_INPUTS.has(token)) continue;
      // The sentence naming a file may say it arrives with Stage 1; it is not
      // shipped here. Only that sentence is exempt, not its neighbours.
      if (sentenceAround(paragraph, match.index).includes('with Stage 1')) continue;
      const file = namedFile(docPath, token, root);
      if (!existsSync(file)) broken.push(`${token} -> ${path.relative(root, file)}`);
    }
  }
  return broken;
}
