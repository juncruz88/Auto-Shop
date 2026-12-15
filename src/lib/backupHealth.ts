import { plural } from './format';

/**
 * Tracks when the shop's records last left this phone in a file the user chose.
 * Local snapshots live on the device, so without an off-device copy a lost or
 * wiped phone takes the whole shop with it.
 */
export const OFF_DEVICE_DUE_DAYS = 7;
export const OFF_DEVICE_STORAGE_KEY = 'ridgeline:off-device-backup';
export const OFF_DEVICE_EVENT = 'off-device-backup-saved';

export type OffDeviceState = 'never' | 'ok' | 'due';

export interface OffDeviceHealth {
  state: OffDeviceState;
  lastSavedAt: string | null;
  days: number | null;
  summary: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function readLastOffDeviceSave(): string | null {
  try {
    const value = storage()?.getItem(OFF_DEVICE_STORAGE_KEY);
    return value && !Number.isNaN(Date.parse(value)) ? value : null;
  } catch {
    return null;
  }
}

/** Records a copy that was actually written outside the app's own storage. */
export function markOffDeviceSave(at: Date = new Date()): string {
  const value = at.toISOString();
  try {
    storage()?.setItem(OFF_DEVICE_STORAGE_KEY, value);
  } catch {
    // Blocked storage only loses the reminder, never the shop data.
  }
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event(OFF_DEVICE_EVENT));
    }
  } catch {
    // A host without a full window object still records the timestamp above.
  }
  return value;
}

export function offDeviceHealth(
  lastSavedAt: string | null,
  now: Date = new Date(),
): OffDeviceHealth {
  const saved = lastSavedAt ? Date.parse(lastSavedAt) : Number.NaN;
  if (Number.isNaN(saved)) {
    return {
      state: 'never',
      lastSavedAt: null,
      days: null,
      summary: 'No copy of the shop records has been saved off this phone yet.',
    };
  }

  const days = Math.max(0, Math.floor((now.getTime() - saved) / DAY_MS));
  const summary =
    days === 0
      ? 'A copy of the shop records was saved off this phone today.'
      : `The last copy saved off this phone was ${plural(days, 'day')} ago.`;

  return {
    state: days >= OFF_DEVICE_DUE_DAYS ? 'due' : 'ok',
    lastSavedAt,
    days,
    summary,
  };
}
