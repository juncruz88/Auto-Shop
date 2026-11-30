import { useCallback, useEffect, useState } from 'react';
import {
  OFF_DEVICE_EVENT,
  offDeviceHealth,
  readLastOffDeviceSave,
  type OffDeviceHealth,
} from './backupHealth';

/** Keeps a component's warning in step with backups saved anywhere in the app. */
export function useBackupHealth(): OffDeviceHealth {
  const [health, setHealth] = useState<OffDeviceHealth>(() =>
    offDeviceHealth(readLastOffDeviceSave()),
  );
  const refresh = useCallback(() => setHealth(offDeviceHealth(readLastOffDeviceSave())), []);

  useEffect(() => {
    window.addEventListener(OFF_DEVICE_EVENT, refresh);
    // Native code confirms a completed Android save, since the picker is async.
    window.addEventListener('android-backup-saved', refresh);
    return () => {
      window.removeEventListener(OFF_DEVICE_EVENT, refresh);
      window.removeEventListener('android-backup-saved', refresh);
    };
  }, [refresh]);

  return health;
}
