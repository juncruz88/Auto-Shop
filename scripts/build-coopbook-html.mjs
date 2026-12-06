#!/usr/bin/env node
/**
 * Builds downloads/coopbook.html from the single-file builder.
 * check:coopbook-single-file runs that same builder, so a committed file that
 * this script would no longer produce fails the Tests job.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { buildSingleFile } from './coopbook-single-file.mjs';

const root = process.cwd();
const appDir = path.join(root, 'apps', 'coopbook');
const target = path.join(root, 'downloads', 'coopbook.html');

const single = await buildSingleFile(appDir);

await mkdir(path.dirname(target), { recursive: true });
await writeFile(target, single);
console.log(`Single-file app: ${path.relative(root, target)} (${Math.round(single.length / 1024)} KB)`);
