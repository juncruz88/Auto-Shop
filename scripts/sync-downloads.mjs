#!/usr/bin/env node
/**
 * Copies the built APK and single-file HTML into public/downloads so the site
 * serves them from /downloads/... instead of sending people to GitHub.
 * The copies are generated output and are gitignored.
 */
import { copyFile, mkdir, stat } from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();
const source = path.join(root, 'downloads');
const target = path.join(root, 'public', 'downloads');
const files = ['ridgeline-auto-shop.apk', 'ridgeline-auto-shop.html'];

await mkdir(target, { recursive: true });
for (const file of files) {
  const from = path.join(source, file);
  const info = await stat(from).catch(() => null);
  if (!info?.isFile() || info.size === 0) {
    console.error(`Missing ${path.relative(root, from)} — build the downloads first.`);
    process.exit(1);
  }
  await copyFile(from, path.join(target, file));
}
console.log(`Site downloads: ${files.join(', ')} → public/downloads/`);
