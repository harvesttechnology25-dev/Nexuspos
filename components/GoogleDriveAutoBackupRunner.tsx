import React, { useEffect, useRef } from 'react';
import { useStore } from '../context/StoreContext';
import { authFetch } from '../services/authSession';
import {
  getGoogleDriveAccessToken,
  getGoogleDriveUser,
  executeFullSystemDriveUpload,
  DriveAuthExpiredError,
} from '../services/googleDriveBackupService';

export const GoogleDriveAutoBackupRunner: React.FC = () => {
  const { user } = useStore();
  const isVendor = user?.role === 'VENDOR' || user?.username === 'vendor';
  const runningRef = useRef(false);

  useEffect(() => {
    if (!isVendor) return;

    const checkAndRunDriveBackup = async () => {
      if (runningRef.current) return;
      const accessToken = getGoogleDriveAccessToken();
      if (!accessToken) return;

      try {
        const res = await authFetch('/api/vendor/system-backup/config', { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json();
        const cfg = data?.config;
        if (!cfg || !cfg.googleDriveEnabled) return;

        const intervalMs = Math.max(1, Number(cfg.googleDriveIntervalHours) || 24) * 60 * 60 * 1000;
        const lastSyncMs =
          cfg.googleDriveLastSyncAt && !isNaN(Date.parse(cfg.googleDriveLastSyncAt))
            ? Date.parse(cfg.googleDriveLastSyncAt)
            : 0;

        if (!lastSyncMs || Date.now() - lastSyncMs >= intervalMs) {
          runningRef.current = true;
          try {
            await executeFullSystemDriveUpload({
              accessToken,
              authFetchFn: authFetch,
              trigger: 'AUTO',
              folderName: cfg.googleDriveFolderName || 'NexusPOS Backups',
              includeSql: Boolean(cfg.googleDriveIncludeSql),
              syncImages: cfg.googleDriveSyncImages !== false,
              connectedEmail: getGoogleDriveUser()?.email || cfg.googleDriveEmail || undefined,
            });
            window.dispatchEvent(new CustomEvent('nexus-drive-backup-completed'));
          } finally {
            runningRef.current = false;
          }
        }
      } catch (err: any) {
        runningRef.current = false;
        if (!(err instanceof DriveAuthExpiredError)) {
          console.warn('[GoogleDriveAutoBackup] Scheduled check skipped:', err?.message || err);
        }
      }
    };

    const timer = window.setInterval(checkAndRunDriveBackup, 60 * 1000);
    const onConfigUpdated = () => {
      void checkAndRunDriveBackup();
    };
    window.addEventListener('nexus-drive-backup-config-updated', onConfigUpdated);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener('nexus-drive-backup-config-updated', onConfigUpdated);
    };
  }, [isVendor]);

  return null;
};
