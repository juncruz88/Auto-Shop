import type { ExternalBackupStatus } from './localBackups';

/**
 * Android can copy every snapshot to a folder the user picks once (Google
 * Drive, an SD card, a USB disk). The invitation is shown a single time, then
 * the choice lives in Settings.
 */
export const BACKUP_FOLDER_PROMPT_KEY = 'ridgeline:backup-folder-prompt';

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function readBackupFolderPrompted(): boolean {
  try {
    return storage()?.getItem(BACKUP_FOLDER_PROMPT_KEY) === 'done';
  } catch {
    return false;
  }
}

export function markBackupFolderPrompted(): void {
  try {
    storage()?.setItem(BACKUP_FOLDER_PROMPT_KEY, 'done');
  } catch {
    // A blocked store only means the invitation may appear again.
  }
}

export function shouldAskForBackupFolder(
  status: ExternalBackupStatus,
  prompted: boolean,
): boolean {
  return status.available && !status.configured && !prompted;
}
