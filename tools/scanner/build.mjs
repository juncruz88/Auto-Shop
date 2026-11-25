// Regenerates the iPhone barcode reader inlined in index.html: a small IIFE
// wrapping the barcode-detector polyfill over zxing-wasm, with the reader's
// WebAssembly binary compiled into it as base64 text. Nothing is fetched from
// a CDN at runtime, so index.html stays a single offline file.
//
//   cd tools/scanner && npm i && node build.mjs
//
// It rewrites the block between <!--zx-scan-start--> and <!--zx-scan-end-->.
import { build } from 'esbuild';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const htmlPath = join(root, 'index.html');

const wasmDir = join(process.cwd(), 'node_modules', 'zxing-wasm', 'dist', 'reader');
const wasmName = readdirSync(wasmDir).find(f => f.endsWith('.wasm'));
if (!wasmName) throw new Error('no reader wasm found in ' + wasmDir);
const wasm = readFileSync(join(wasmDir, wasmName));
const base64 = wasm.toString('base64');

const entry = `
import { BarcodeDetector, prepareZXingModule } from 'barcode-detector/pure';

let loading;
window.__zxFallback = {
  Detector: BarcodeDetector,
  // Called on the first camera scan, so the WebAssembly is only compiled if it is used.
  load(){
    return loading || (loading = (async () => {
      const binary = Uint8Array.from(atob(__ZXING_WASM__), c => c.charCodeAt(0));
      await prepareZXingModule({ overrides: { wasmBinary: binary }, fireImmediately: true });
    })());
  }
};
`;

const bundle = (
  await build({
    stdin: { contents: entry, resolveDir: process.cwd(), loader: 'js' },
    bundle: true,
    minify: true,
    format: 'iife',
    target: 'es2020',
    legalComments: 'none',
    define: { __ZXING_WASM__: JSON.stringify(base64) },
    write: false,
  })
).outputFiles[0].text;

if (bundle.includes('</script')) throw new Error('bundle would close the HTML script tag');

const start = '<!--zx-scan-start-->';
const end = '<!--zx-scan-end-->';
const html = readFileSync(htmlPath, 'utf8');
const i = html.indexOf(start);
const j = html.indexOf(end);
if (i < 0 || j < i) throw new Error('zx-scan markers missing from index.html');

const block = [start, `<script>${bundle}</script>`, end].join('\n');

writeFileSync(htmlPath, html.slice(0, i) + block + html.slice(j + end.length));
console.log(`wasm ${wasm.length} B, base64 ${base64.length} chars, bundle ${bundle.length} chars`);
