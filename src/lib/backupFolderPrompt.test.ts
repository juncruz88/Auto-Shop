import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExternalBackupStatus } from './localBackups';
import {
  BACKUP_FOLDER_PROMPT_KEY,
  markBackupFolderPrompted,
  readBackupFolderPrompted,
  shouldAskForBackupFolder,
} from './backupFolderPrompt';

function status(overrides: Partial<ExternalBackupStatus> = {}): ExternalBackupStatus {
  return {
    available: true,
    configured: false,
    ready: false,
    label: '',
    ...overrides,
  };
}

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  } as unknown as Storage;
}

describe('backup folder prompt', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', memoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('asks once on Android when no folder is chosen yet', () => {
    expect(shouldAskForBackupFolder(status(), false)).toBe(true);
    expect(shouldAskForBackupFolder(status(), true)).toBe(false);
  });

  it('never asks where the folder bridge does not exist', () => {
    expect(shouldAskForBackupFolder(status({ available: false }), false)).toBe(false);
  });

  it('stays quiet once a folder is configured', () => {
    expect(
      shouldAskForBackupFolder(status({ configured: true, label: 'Drive' }), false),
    ).toBe(false);
  });

  it('remembers the invitation across launches', () => {
    expect(readBackupFolderPrompted()).toBe(false);
    markBackupFolderPrompted();
    expect(readBackupFolderPrompted()).toBe(true);
    expect(BACKUP_FOLDER_PROMPT_KEY).toBe('ridgeline:backup-folder-prompt');
  });

  it('treats blocked storage as not yet asked', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    });

    expect(readBackupFolderPrompted()).toBe(false);
    expect(() => markBackupFolderPrompted()).not.toThrow();
  });
});
