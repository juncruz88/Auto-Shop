import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { BROWSER_TARGET } from './scripts/browser-target.mjs';

export default defineConfig({
  plugins: [react()],
  build: {
    // Keep the vite 6 floor instead of vite 8's raised default; the reason is
    // in scripts/browser-target.mjs, which the single-file build shares.
    target: BROWSER_TARGET,
  },
  server: {
    host: '0.0.0.0',
    port: 3003,
    strictPort: true,
  },
});
