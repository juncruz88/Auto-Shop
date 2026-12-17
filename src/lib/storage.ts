export type StorageIssue = 'full' | 'unavailable';

export const STORAGE_ISSUE_MESSAGE: Record<StorageIssue, string> = {
  full: 'Phone storage is full. New changes are not saved on this phone. Download a backup now, then remove photos or old records to free space.',
  unavailable:
    'This phone is not saving shop data. Download a backup now, before you close the app.',
};

function isQuotaError(error: unknown): boolean {
  const candidate = error as { name?: unknown; code?: unknown } | null;
  if (!candidate) return false;
  return (
    candidate.name === 'QuotaExceededError' ||
    candidate.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    candidate.code === 22 ||
    candidate.code === 1014
  );
}

/** Tells why a save failed: the phone is full, or it blocks storage. */
export function storageIssueFrom(error: unknown): StorageIssue {
  return isQuotaError(error) ? 'full' : 'unavailable';
}

/** Saves the shop state and reports why when the phone refuses it. */
export function saveStoredState(key: string, value: string): StorageIssue | null {
  try {
    localStorage.setItem(key, value);
    return null;
  } catch (error) {
    return storageIssueFrom(error);
  }
}
