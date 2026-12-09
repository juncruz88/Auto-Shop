import { describe, expect, it, vi } from 'vitest';
import { runWithSafetySnapshot } from './safetyGate';

describe('runWithSafetySnapshot', () => {
  it('does not replace shop data when the safety snapshot fails', async () => {
    const replace = vi.fn();

    const result = await runWithSafetySnapshot(
      async () => {
        throw new Error('Quota exceeded.');
      },
      replace,
    );

    expect(replace).not.toHaveBeenCalled();
    expect(result).toEqual({
      ok: false,
      error:
        'Could not save a safety snapshot: Quota exceeded. The current shop was not replaced.',
    });
  });

  it('replaces shop data only after the safety snapshot succeeds', async () => {
    const calls: string[] = [];
    const replace = vi.fn(() => {
      calls.push('replace');
    });

    const result = await runWithSafetySnapshot(async () => {
      calls.push('snapshot');
    }, replace);

    expect(result).toEqual({ ok: true });
    expect(calls).toEqual(['snapshot', 'replace']);
  });

  it('uses a fallback reason when the snapshot failure has no message', async () => {
    const replace = vi.fn();

    const result = await runWithSafetySnapshot(async () => {
      throw '';
    }, replace);

    expect(replace).not.toHaveBeenCalled();
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain('Local snapshot storage is unavailable.');
      expect(result.error).toContain('The current shop was not replaced.');
    }
  });
});
