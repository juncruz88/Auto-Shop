import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    // vite 8 raised the default target to Baseline Widely Available (Chrome 111+,
    // Safari 16.4+ in 2026), but the app still runs in old Android WebViews.
    // Keep the vite 6 baseline explicitly instead of inheriting the new one.
    target: ['es2020', 'edge88', 'firefox78', 'chrome87', 'safari14'],
  },
  server: {
    host: '0.0.0.0',
    port: 3003,
    strictPort: true,
  },
});
