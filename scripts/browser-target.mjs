// The one browser floor for this app, shared by vite.config.ts and
// scripts/build-single-file.mjs so the two cannot drift apart.
//
// Vite 8 defaults to Baseline Widely Available (Chrome 111+, Safari 16.4+ in
// 2026), but the APK runs the bundle inside the device's Android System
// WebView. This is vite 6's "modules" baseline, and it only lowers syntax --
// no polyfills are added for anything missing from an old WebView.
export const BROWSER_TARGET = ['es2020', 'edge88', 'firefox78', 'chrome87', 'safari14'];
