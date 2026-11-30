import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  OFF_DEVICE_DUE_DAYS,
  OFF_DEVICE_STORAGE_KEY,
  markOffDeviceSave,
  offDeviceHealth,
  readLastOffDeviceSave,
} from './backupHealth';

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-11-30T09:00:00.000Z');

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  } as unknown as Storage;
}

describe('off-device backup health', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', memoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reports never saved when there is no readable timestamp', () => {
    expect(offDeviceHealth(null, NOW)).toMatchObject({
      state: 'never',
      days: null,
      lastSavedAt: null,
    });
    expect(offDeviceHealth('not a date', NOW).state).toBe('never');
  });

  it('stays ok until the due day, then warns with the elapsed days', () => {
    const six = new Date(NOW.getTime() - 6 * DAY).toISOString();
    const seven = new Date(NOW.getTime() - 7 * DAY).toISOString();

    expect(offDeviceHealth(six, NOW)).toMatchObject({ state: 'ok', days: 6 });
    expect(offDeviceHealth(seven, NOW)).toMatchObject({ state: 'due', days: 7 });
    expect(offDeviceHealth(seven, NOW).summary).toContain('7 days');
    expect(
      offDeviceHealth(new Date(NOW.getTime() - 13 * DAY).toISOString(), NOW).summary,
    ).toContain('13 days');
    expect(OFF_DEVICE_DUE_DAYS).toBe(7);
  });

  it('says one day, not one days', () => {
    const one = new Date(NOW.getTime() - DAY - 1000).toISOString();
    expect(offDeviceHealth(one, NOW).summary).toContain('1 day ago');
    expect(offDeviceHealth(one, NOW).summary).not.toContain('1 days');
  });

  it('reports a copy saved today', () => {
    expect(offDeviceHealth(new Date(NOW.getTime() - 60_000).toISOString(), NOW)).toMatchObject({
      state: 'ok',
      days: 0,
    });
  });

  it('remembers a save under its own key', () => {
    expect(readLastOffDeviceSave()).toBeNull();

    const saved = markOffDeviceSave(new Date('2026-11-30T08:00:00.000Z'));

    expect(saved).toBe('2026-11-30T08:00:00.000Z');
    expect(readLastOffDeviceSave()).toBe(saved);
    expect(OFF_DEVICE_STORAGE_KEY).toBe('ridgeline:off-device-backup');
  });

  it('survives storage that refuses to read or write', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    });

    expect(readLastOffDeviceSave()).toBeNull();
    expect(markOffDeviceSave(NOW)).toBe(NOW.toISOString());
  });
});
