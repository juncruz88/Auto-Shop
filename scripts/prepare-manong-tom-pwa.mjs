#!/usr/bin/env node
/**
 * Builds the deployable Manong Tom Taxi PWA: takes the single HTML app, adds
 * the web-app manifest, Apple touch icon and install meta tags, then stages it
 * with the manifest, service worker and icons.
 *
 * Source order: apps/manong-tom-taxi/index.html, then the original filename at
 * the project root. Ridgeline files are never touched.
 */
import { copyFile, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();
const app = path.join(root, 'apps', 'manong-tom-taxi');
const out = path.join(root, 'dist-manongtom');
const candidates = [
  path.join(app, 'index.html'),
  path.join(root, 'manong_tom_taxi_cloud_v1_menu_fixed_v9.html'),
];

async function existingFile(candidate) {
  const info = await stat(candidate).catch(() => null);
  return info?.isFile() && info.size > 0 ? candidate : null;
}

let source = null;
for (const candidate of candidates) {
  source = await existingFile(candidate);
  if (source) break;
}

if (!source) {
  console.error('Missing the Manong Tom Taxi HTML. Add either:');
  for (const candidate of candidates) console.error(`  ${path.relative(root, candidate)}`);
  process.exit(1);
}

const HEAD_TAGS = [
  {
    test: /rel\s*=\s*["']manifest["']/i,
    tag: '<link rel="manifest" href="./manifest.webmanifest">',
  },
  {
    test: /rel\s*=\s*["']apple-touch-icon["']/i,
    tag: '<link rel="apple-touch-icon" href="./icons/apple-touch-icon.png">',
  },
  {
    test: /name\s*=\s*["']mobile-web-app-capable["']/i,
    tag: '<meta name="mobile-web-app-capable" content="yes">',
  },
  {
    test: /name\s*=\s*["']apple-mobile-web-app-capable["']/i,
    tag: '<meta name="apple-mobile-web-app-capable" content="yes">',
  },
  {
    test: /name\s*=\s*["']apple-mobile-web-app-status-bar-style["']/i,
    tag: '<meta name="apple-mobile-web-app-status-bar-style" content="default">',
  },
  {
    test: /name\s*=\s*["']apple-mobile-web-app-title["']/i,
    tag: '<meta name="apple-mobile-web-app-title" content="Manong Tom Taxi">',
  },
];

const WORKER = [
  '<script>',
  "if ('serviceWorker' in navigator && location.protocol === 'https:') {",
  "  navigator.serviceWorker.register('./sw.js').catch(function () {});",
  '}',
  '</script>',
].join('\n');

let html = await readFile(source, 'utf8');

const headAdditions = HEAD_TAGS.filter((item) => !item.test.test(html)).map((item) => item.tag);
if (headAdditions.length > 0) {
  const headAt = html.toLowerCase().lastIndexOf('</head>');
  if (headAt === -1) {
    console.error(`${path.relative(root, source)} has no </head> to add the install tags to.`);
    process.exit(1);
  }
  html = html.slice(0, headAt) + headAdditions.join('\n') + '\n' + html.slice(headAt);
}

if (!/navigator\.serviceWorker\.register\s*\(/.test(html)) {
  const bodyAt = html.toLowerCase().lastIndexOf('</body>');
  if (bodyAt === -1) {
    console.error(`${path.relative(root, source)} has no </body> to add the service worker to.`);
    process.exit(1);
  }
  html = html.slice(0, bodyAt) + WORKER + '\n' + html.slice(bodyAt);
}

await rm(out, { recursive: true, force: true });
await mkdir(path.join(out, 'icons'), { recursive: true });
await writeFile(path.join(out, 'index.html'), html);
await copyFile(path.join(app, 'manifest.webmanifest'), path.join(out, 'manifest.webmanifest'));
await copyFile(path.join(app, 'sw.js'), path.join(out, 'sw.js'));
for (const icon of await readdir(path.join(app, 'icons'))) {
  await copyFile(path.join(app, 'icons', icon), path.join(out, 'icons', icon));
}

console.log(`Manong Tom Taxi PWA: ${path.relative(root, out)}/ (from ${path.relative(root, source)})`);
