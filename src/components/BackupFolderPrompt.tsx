import { useEffect, useRef, useState } from 'react';
import { useShop } from '../store';
import {
  chooseExternalBackupFolder,
  getExternalBackupStatus,
  saveLocalBackup,
  type ExternalBackupStatus,
} from '../lib/localBackups';
import {
  markBackupFolderPrompted,
  readBackupFolderPrompted,
  shouldAskForBackupFolder,
} from '../lib/backupFolderPrompt';
import { Button, Modal } from './ui';

/**
 * Android-only: offers once to copy every snapshot to a folder the user picks,
 * so a lost or wiped phone is not the end of the shop's records.
 */
export default function BackupFolderPrompt() {
  const { state } = useShop();
  const [status, setStatus] = useState<ExternalBackupStatus>(() =>
    getExternalBackupStatus(),
  );
  const [prompted, setPrompted] = useState(() => readBackupFolderPrompted());
  const wasConfigured = useRef(status.configured);

  useEffect(() => {
    const refresh = () => setStatus(getExternalBackupStatus());
    window.addEventListener('android-auto-backups-changed', refresh);
    return () => window.removeEventListener('android-auto-backups-changed', refresh);
  }, []);

  // Put the current shop in the folder as soon as the choice is made, rather
  // than waiting for the next timed snapshot.
  useEffect(() => {
    if (status.configured && !wasConfigured.current) {
      void saveLocalBackup(state).catch(() => {
        // The next snapshot retries; Settings reports a folder that cannot be written.
      });
    }
    wasConfigured.current = status.configured;
  }, [status.configured, state]);

  if (!shouldAskForBackupFolder(status, prompted)) return null;

  function chooseFolder() {
    markBackupFolderPrompted();
    setPrompted(true);
    chooseExternalBackupFolder();
  }

  function dismiss() {
    markBackupFolderPrompted();
    setPrompted(true);
  }

  return (
    <Modal
      title="Keep a copy off this phone"
      subtitle="Choose a folder once and every snapshot is copied there automatically."
      onClose={dismiss}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={dismiss}>
            Not now
          </Button>
          <Button onClick={chooseFolder}>Choose folder</Button>
        </>
      }
    >
      <p>
        Pick a folder on Google Drive, an SD card, a USB disk or your computer's storage. Android
        asks for access once, then this app copies each snapshot there as you work — in addition
        to the copies already kept on the phone.
      </p>
      <p className="muted">
        You can change or remove the folder in Settings. To restore from it, use Restore from file.
      </p>
    </Modal>
  );
}
