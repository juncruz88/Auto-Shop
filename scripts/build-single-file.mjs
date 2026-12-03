import { build } from 'vite';
import react from '@vitejs/plugin-react';
import { BROWSER_TARGET } from './browser-target.mjs';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();
const outDir = path.join(root, '.singlefile-build');
const target = path.join(root, 'downloads', 'ridgeline-auto-shop.html');

await build({
  root,
  configFile: false,
  logLevel: 'warn',
  plugins: [react()],
  base: './',
  define: { __SINGLE_FILE__: 'true' },
  build: {
    outDir,
    emptyOutDir: true,
    cssCodeSplit: false,
    modulePreload: false,
    // This file runs with configFile: false, so it does not inherit the target
    // from vite.config.ts; both read the same floor from browser-target.mjs.
    target: BROWSER_TARGET,
    rollupOptions: { output: { codeSplitting: false } },
  },
});

let html = await readFile(path.join(outDir, 'index.html'), 'utf8');
const assets = await readdir(path.join(outDir, 'assets'));
const cssFile = assets.find((file) => file.endsWith('.css'));
const jsFile = assets.find((file) => file.endsWith('.js'));

if (!jsFile) throw new Error('Build produced no JavaScript bundle');

const css = cssFile ? await readFile(path.join(outDir, 'assets', cssFile), 'utf8') : '';
const js = (await readFile(path.join(outDir, 'assets', jsFile), 'utf8')).replace(
  /<\/script/gi,
  '<\\/script',
);

html = html
  .replace(/<link rel="stylesheet"[^>]*>/g, () => `<style>${css}</style>`)
  .replace(
    /<script type="module"[^>]*src="[^"]*"[^>]*><\/script>/g,
    () => `<script type="module">${js}</script>`,
  )
  .replace(/<link rel="manifest"[^>]*>/g, '')
  .replace(/<link rel="apple-touch-icon"[^>]*>/g, '')
  // Deployment-only build stamp; the standalone file has no live commit to name.
  .replace(/<meta name="app-build"[^>]*>\s*/g, '');

// The regexes above silently do nothing if vite changes its HTML shape, which
// would ship the APK with external references it cannot load. Fail loudly.
const external = [
  /<script[^>]*\ssrc=[^>]*>/i,
  /<link[^>]*rel=["']?stylesheet[^>]*>/i,
]
  .map((pattern) => html.match(pattern)?.[0])
  .filter(Boolean);

if (external.length > 0) {
  throw new Error(
    `Single-file build left external references (${external.join(', ')}); update the inlining patterns in scripts/build-single-file.mjs`,
  );
}

await mkdir(path.dirname(target), { recursive: true });
await writeFile(target, html);
await rm(outDir, { recursive: true, force: true });

console.log(`Single-file app: ${target} (${Math.round(html.length / 1024)} KB)`);
