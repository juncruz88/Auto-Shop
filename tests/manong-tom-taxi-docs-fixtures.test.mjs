import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { brokenCodeNames, brokenLinks } from './manong-tom-taxi-docs-guard.mjs';

let root;
let docPath;

beforeAll(() => {
  root = mkdtempSync(path.join(tmpdir(), 'mtt-docs-'));
  writeFileSync(path.join(root, 'present.md'), '# Present\n');
  docPath = path.join(root, 'README.md');
  writeFileSync(
    docPath,
    [
      '# Fixture docs',
      '',
      'Keep [the present file](present.md) linked, not [the missing file](missing.md).',
      '',
      'The runbook (`ships.md`, ships with Stage 1) arrives later. See `gone-code.md` and `manong_tom_taxi_cloud_v1_menu_fixed_v9.html`.',
      '',
      '`present.md` resolves from the fixture root too.',
      '',
    ].join('\n'),
  );
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('Manong Tom Taxi docs guard', () => {
  it('reports a dangling markdown link', () => {
    expect(brokenLinks(docPath, root)).toEqual(['missing.md -> missing.md']);
  });

  it('reports a dangling backticked path', () => {
    expect(brokenCodeNames(docPath, root)).toEqual(['gone-code.md -> gone-code.md']);
  });

  it('exempts the sentence that says a file arrives with Stage 1', () => {
    expect(brokenCodeNames(docPath, root)).not.toContain('ships.md -> ships.md');
  });

  it('exempts the optional source location', () => {
    expect(brokenCodeNames(docPath, root)).not.toContain(
      'manong_tom_taxi_cloud_v1_menu_fixed_v9.html -> manong_tom_taxi_cloud_v1_menu_fixed_v9.html',
    );
  });
});
