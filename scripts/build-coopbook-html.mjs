#!/usr/bin/env node
/**
 * Builds downloads/coopbook.html: the whole record book in one file, opened
 * from a phone's Files app or hosted inside the Coopbook APK. The stylesheet
 * and the script are inlined so nothing is fetched, and the tab icon becomes a
 * data URI; the page and module are both inline, which a file:// URL allows.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();
const appDir = path.join(root, 'apps', 'coopbook');
const target = path.join(root, 'downloads', 'coopbook.html');

const [source, css, js, icon] = await Promise.all([
  readFile(path.join(appDir, 'index.html'), 'utf8'),
  readFile(path.join(appDir, 'styles.css'), 'utf8'),
  readFile(path.join(appDir, 'app.js'), 'utf8'),
  readFile(path.join(appDir, 'icon.svg'), 'utf8'),
]);

const iconUri = `data:image/svg+xml;utf8,${encodeURIComponent(icon.trim())}`;

// The release notes travel inside the single file, so the app shows them on the
// phone without a network fetch; the site reads the same file next to the app.
const notes = await readFile(path.join(appDir, 'RELEASE-NOTES.md'), 'utf8');
const notesTag = `<script type="text/plain" id="release-notes-source">\n${notes.replace(/<\/script/gi, '<\\/script')}\n</script>`;

const html = source
  .replace(/<link rel="stylesheet"[^>]*>/, () => `<style>\n${css}</style>`)
  .replace(
    /<script type="module" src="app\.js"><\/script>/,
    () => `<script type="module">\n${js.replace(/<\/script/gi, '<\\/script')}\n</script>`,
  )
  .replace(/<link rel="manifest"[^>]*>\s*/g, '')
  .replace(/<link rel="apple-touch-icon"[^>]*>\s*/g, '')
  .replace(/<link rel="icon"[^>]*>/, () => `<link rel="icon" href="${iconUri}" type="image/svg+xml" />`)
  .replace(/<meta name="theme-color"[^>]*>/, '<meta name="theme-color" content="#1f5d3a" />')
  .replace(/src="icon\.svg"/g, () => `src="${iconUri}"`)
  .replace(/href="icon\.svg"/g, () => `href="${iconUri}"`);

const leftovers = html.match(/\b(?:src|href)="(?!data:|#)[^"]+"/g) ?? [];
if (leftovers.length > 0) {
  console.error(`The single file still fetches ${leftovers.join(', ')}`);
  process.exit(1);
}
if (!html.includes('<script type="module">') || !html.includes('<style>')) {
  console.error('The stylesheet or the script did not inline — index.html changed shape');
  process.exit(1);
}

const single = html.replace('</body>', () => `${notesTag}\n</body>`);
if (!single.includes('id="release-notes-source"')) {
  console.error('The release notes did not inline — index.html changed shape');
  process.exit(1);
}

await mkdir(path.dirname(target), { recursive: true });
await writeFile(target, single);
console.log(`Single-file app: ${path.relative(root, target)} (${Math.round(single.length / 1024)} KB)`);
