import { afterEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_ISSUE_MESSAGE, saveStoredState, storageIssueFrom } from './storage';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('storage issue', () => {
  it('names a full phone from a quota error', () => {
    const quota = new Error('full');
    quota.name = 'QuotaExceededError';
    expect(storageIssueFrom(quota)).toBe('full');

    const firefox = { name: 'NS_ERROR_DOM_QUOTA_REACHED', code: 1014 };
    expect(storageIssueFrom(firefox)).toBe('full');
    expect(storageIssueFrom({ name: 'QuotaExceededError', code: 22 })).toBe('full');
  });

  it('names a blocked or missing phone storage', () => {
    expect(storageIssueFrom(new Error('blocked'))).toBe('unavailable');
    expect(storageIssueFrom('no storage')).toBe('unavailable');
    expect(storageIssueFrom(null)).toBe('unavailable');
  });

  it('saves the state and reports a full phone', () => {
    const store: Record<string, string> = {};
    vi.stubGlobal('localStorage', {
      setItem: (key: string, value: string) => {
        store[key] = value;
      },
    });
    expect(saveStoredState('shop', '{"jobs":[]}')).toBeNull();
    expect(store.shop).toBe('{"jobs":[]}');

    vi.stubGlobal('localStorage', {
      setItem: () => {
        const error = new Error('full');
        error.name = 'QuotaExceededError';
        throw error;
      },
    });
    expect(saveStoredState('shop', '{"jobs":[]}')).toBe('full');

    vi.stubGlobal('localStorage', {
      setItem: () => {
        throw new Error('blocked');
      },
    });
    expect(saveStoredState('shop', '{"jobs":[]}')).toBe('unavailable');
  });

  it('tells the shop what to do about a full phone', () => {
    expect(STORAGE_ISSUE_MESSAGE.full).toContain('storage is full');
    expect(STORAGE_ISSUE_MESSAGE.full).toContain('Download a backup');
    expect(STORAGE_ISSUE_MESSAGE.unavailable).toContain('not saving shop data');
  });
});
