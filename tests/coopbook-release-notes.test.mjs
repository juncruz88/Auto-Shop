/*
 * Coopbook's release-notes link: Settings opens the notes in the app, the site
 * serves apps/coopbook/RELEASE-NOTES.md next to it, and the single-file APK
 * build inlines that file so the notes read offline. A break in any of those
 * would leave a farmer with a dead button that only a phone would reveal, so
 * the shipped files are checked here instead of only by eye.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const appDir = path.join(root, 'apps', 'coopbook');

const app = readFileSync(path.join(appDir, 'app.js'), 'utf8');
const notes = readFileSync(path.join(appDir, 'RELEASE-NOTES.md'), 'utf8');
const worker = readFileSync(path.join(appDir, 'sw.js'), 'utf8');
const builder = readFileSync(path.join(root, 'scripts', 'coopbook-single-file.mjs'), 'utf8');
const single = readFileSync(path.join(root, 'downloads', 'coopbook.html'), 'utf8');

describe('coopbook release notes link', () => {
  it('has a 1.0.4 entry to show', () => {
    expect(notes).toMatch(/^## 1\.0\.4$/m);
  });

  it('opens the notes from the Settings panel', () => {
    expect(app).toContain('data-action="release-notes"');
    expect(app).toContain("action === 'release-notes'");
    expect(app).toContain('openReleaseNotes()');
  });

  it('reads the bundled notes first and falls back to the served file', () => {
    expect(app).toContain("getElementById('release-notes-source')");
    expect(app).toContain("fetch('RELEASE-NOTES.md', { cache: 'no-cache' })");
  });

  it('lets the dialog wrap the notes instead of keeping markdown line breaks', () => {
    expect(app).not.toContain("replace(/\\n/g, '<br />')");
  });

  it('inlines the notes in the single-file build and refuses to ship without them', () => {
    expect(builder).toContain('RELEASE-NOTES.md');
    expect(builder).toContain('release-notes-source');
    expect(builder).toContain('did not inline');
  });

  it('ships a single file that already carries the notes', () => {
    expect(single).toContain('id="release-notes-source"');
    expect(single).toContain('## 1.0.4');
  });

  it('caches the notes for the offline shell', () => {
    expect(worker).toContain("'./RELEASE-NOTES.md'");
  });
});
