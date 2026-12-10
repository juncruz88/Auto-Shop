import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const scriptPath = fileURLToPath(
  new URL('../scripts/manong-tom-taxi-stage2-4-dry-run.sh', import.meta.url),
);

function runDryRun({ url, stagingHost, psqlExitCode = 0 }) {
  const dir = mkdtempSync(join(tmpdir(), 'mtt-dry-run-'));
  const bin = join(dir, 'bin');
  const output = join(dir, 'psql-input.sql');
  const fakePsql = join(bin, 'psql');

  mkdirSync(bin);
  writeFileSync(
    fakePsql,
    '#!/usr/bin/env bash\ncat > "$FAKE_PSQL_OUTPUT"\nexit "${FAKE_PSQL_EXIT_CODE:-0}"\n',
  );
  chmodSync(fakePsql, 0o755);

  const env = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH ?? ''}`,
    FAKE_PSQL_OUTPUT: output,
    FAKE_PSQL_EXIT_CODE: String(psqlExitCode),
  };

  if (url === undefined) delete env.SUPABASE_DB_URL;
  else env.SUPABASE_DB_URL = url;

  if (stagingHost === undefined) delete env.STAGING_DB_HOST;
  else env.STAGING_DB_HOST = stagingHost;

  const result = spawnSync('bash', [scriptPath], {
    env,
    encoding: 'utf8',
  });

  return {
    result,
    output,
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}

describe('Manong Tom Taxi Stage 2-4 dry run', () => {
  it('refuses a URL whose host is not the staging host', () => {
    const run = runDryRun({
      url: 'postgres://user:pass@production.example.com:5432/app',
      stagingHost: 'staging.example.com',
    });

    try {
      expect(run.result.status).not.toBe(0);
      expect(run.result.stderr).toContain('Refusing dry run: URL host');
      expect(existsSync(run.output)).toBe(false);
    } finally {
      run.cleanup();
    }
  });

  it('refuses to run when STAGING_DB_HOST is missing', () => {
    const run = runDryRun({
      url: 'postgres://user:pass@staging.example.com:5432/app',
    });

    try {
      expect(run.result.status).not.toBe(0);
      expect(run.result.stderr).toContain('STAGING_DB_HOST');
      expect(existsSync(run.output)).toBe(false);
    } finally {
      run.cleanup();
    }
  });

  it('fails when the readiness check rejects the dry run', () => {
    const run = runDryRun({
      url: 'postgres://user:pass@staging.example.com:5432/app',
      stagingHost: 'staging.example.com',
      psqlExitCode: 1,
    });

    try {
      expect(run.result.status).not.toBe(0);
      expect(run.result.stdout).not.toContain('Dry run rolled back');
      expect(existsSync(run.output)).toBe(true);
    } finally {
      run.cleanup();
    }
  });

  it('runs the guarded transaction and always rolls it back', () => {
    const run = runDryRun({
      url: 'postgres://user:pass@staging.example.com:5432/app',
      stagingHost: 'staging.example.com',
    });

    try {
      expect(run.result.status).toBe(0);
      expect(run.result.stdout).toContain('Dry run rolled back');
      expect(existsSync(run.output)).toBe(true);

      const sql = readFileSync(run.output, 'utf8');
      expect(sql).toMatch(/^begin;$/m);
      expect(sql).toMatch(/^rollback;$/m);
      expect(sql).not.toMatch(/^commit;$/m);
      expect(sql).toContain('from mtt_private.mtt_stage4_retirement_readiness');
      expect(sql).toContain("raise exception 'Stage 4 readiness gate failed");
    } finally {
      run.cleanup();
    }
  });
});
