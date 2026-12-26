import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Database,
  HardDrive,
  Download,
  Upload,
  FileCode,
  FileArchive,
  Clock,
  Mail,
  Save,
  RefreshCw,
  Play,
  Trash2,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  Building2,
  ShoppingBag,
  Receipt,
  Users,
  Power,
  AlertTriangle,
  X,
  Cloud,
  UploadCloud,
  FolderOpen,
  ExternalLink,
  LogOut,
  Image as ImageIcon,
} from 'lucide-react';
import type { User as FirebaseUser } from 'firebase/auth';
import { authFetch } from '../services/authSession';
import {
  initGoogleDriveAuth,
  googleDriveSignIn,
  googleDriveSignInRedirect,
  googleDriveSignOut,
  formatGoogleDriveAuthError,
  listDriveBackupFiles,
  listDriveProductImagesInfo,
  syncProductImagesToDrive,
  executeFullSystemDriveUpload,
  downloadDriveBackupContent,
  deleteDriveBackupFile,
  DriveAuthExpiredError,
  DriveInsufficientScopeError,
  DriveBackupFile,
} from '../services/googleDriveBackupService';

interface SystemBackupConfig {
  enabled: boolean;
  email: string;
  sendEmailOnBackup: boolean;
  intervalHours: number;
  retentionCount: number;
  includeSqlCopy: boolean;
  lastRunAt: string | null;
  lastRunStatus: 'SUCCESS' | 'ERROR' | null;
  lastRunMessage: string | null;
  lastRunFile: string | null;
  lastEmailStatus: 'SENT' | 'SKIPPED' | 'FAILED' | null;
  lastEmailMessage: string | null;
  nextRunAt: string | null;
  googleDriveEnabled: boolean;
  googleDriveEmail: string;
  googleDriveFolderName: string;
  googleDriveIntervalHours: number;
  googleDriveIncludeSql: boolean;
  googleDriveSyncImages: boolean;
  googleDriveLastSyncAt: string | null;
  googleDriveLastSyncStatus: 'SUCCESS' | 'ERROR' | null;
  googleDriveLastSyncFile: string | null;
  googleDriveLastSyncMessage: string | null;
}

interface SavedBackupFile {
  filename: string;
  format: 'json' | 'sql';
  trigger: 'AUTO' | 'MANUAL' | 'PRE_RESTORE';
  sizeBytes: number;
  createdAt: string;
}

interface LiveSystemSummary {
  tenantsCount: number;
  partitionsCount: number;
  totalProducts: number;
  totalSales: number;
  totalCustomers: number;
  totalExpenses: number;
  totalUsers: number;
  transactionsCount: number;
  visitorLogsCount: number;
  uploadedImagesCount?: number;
  uploadedImagesBytes?: number;
  embeddedProductImagesCount?: number;
  totalProductImages?: number;
}

interface VendorSystemBackupTabProps {
  language?: 'en' | 'sw';
  onAutoBackupStatusChange?: (enabled: boolean) => void;
}

const DEFAULT_CONFIG: SystemBackupConfig = {
  enabled: false,
  email: '',
  sendEmailOnBackup: true,
  intervalHours: 24,
  retentionCount: 10,
  includeSqlCopy: true,
  lastRunAt: null,
  lastRunStatus: null,
  lastRunMessage: null,
  lastRunFile: null,
  lastEmailStatus: null,
  lastEmailMessage: null,
  nextRunAt: null,
  googleDriveEnabled: false,
  googleDriveEmail: '',
  googleDriveFolderName: 'NexusPOS Backups',
  googleDriveIntervalHours: 24,
  googleDriveIncludeSql: false,
  googleDriveSyncImages: true,
  googleDriveLastSyncAt: null,
  googleDriveLastSyncStatus: null,
  googleDriveLastSyncFile: null,
  googleDriveLastSyncMessage: null,
};

const INTERVAL_OPTIONS = [
  { hours: 1, labelSw: 'Kila Saa 1', labelEn: 'Every 1 Hour' },
  { hours: 3, labelSw: 'Kila Saa 3', labelEn: 'Every 3 Hours' },
  { hours: 6, labelSw: 'Kila Saa 6', labelEn: 'Every 6 Hours' },
  { hours: 12, labelSw: 'Kila Saa 12', labelEn: 'Every 12 Hours' },
  { hours: 24, labelSw: 'Kila Siku (Saa 24)', labelEn: 'Daily (Every 24 Hours)' },
  { hours: 72, labelSw: 'Kila Siku 3 (Saa 72)', labelEn: 'Every 3 Days (72 Hours)' },
  { hours: 168, labelSw: 'Kila Wiki (Siku 7)', labelEn: 'Weekly (7 Days)' },
];

const RETENTION_OPTIONS = [5, 10, 15, 20, 30];

const formatBytes = (bytes: number): string => {
  const b = Number(bytes || 0);
  if (!Number.isFinite(b) || b <= 0) return '0 B';
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(2)} MB`;
  return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
};

const formatDateTime = (iso: string | null): string => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleString();
};

const isSafeExternalHttpsUrl = (url?: string): boolean => {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
};

export const VendorSystemBackupTab: React.FC<VendorSystemBackupTabProps> = ({
  language = 'sw',
  onAutoBackupStatusChange,
}) => {
  const isSw = language === 'sw';

  const [config, setConfig] = useState<SystemBackupConfig>(DEFAULT_CONFIG);
  const [files, setFiles] = useState<SavedBackupFile[]>([]);
  const [liveSummary, setLiveSummary] = useState<LiveSystemSummary | null>(null);
  const [emailChannel, setEmailChannel] = useState<{ configured: boolean; provider: string | null }>({
    configured: false,
    provider: null,
  });
  const [mysqlConnected, setMysqlConnected] = useState(false);

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isSavingDriveConfig, setIsSavingDriveConfig] = useState(false);
  const [isRunningBackup, setIsRunningBackup] = useState(false);
  const [isDownloading, setIsDownloading] = useState<'json' | 'sql' | string | null>(null);
  const [isRestoring, setIsRestoring] = useState(false);
  const [deletingFilename, setDeletingFilename] = useState<string | null>(null);

  // Google Drive Auth & Files State (in-memory token only)
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [driveToken, setDriveToken] = useState<string | null>(null);
  const [driveUser, setDriveUser] = useState<FirebaseUser | null>(null);
  const [driveReconnectUser, setDriveReconnectUser] = useState<FirebaseUser | null>(null);
  const [isSigningInDrive, setIsSigningInDrive] = useState(false);
  const [driveAuthNotice, setDriveAuthNotice] = useState<string | null>(null);
  const forceDriveConsentRef = useRef<boolean>(false);
  const [driveFiles, setDriveFiles] = useState<DriveBackupFile[]>([]);
  const [isLoadingDriveFiles, setIsLoadingDriveFiles] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [isUploadingToDrive, setIsUploadingToDrive] = useState(false);
  const [isSyncingDriveImages, setIsSyncingDriveImages] = useState(false);
  const [imageSyncProgress, setImageSyncProgress] = useState<{ done: number; total: number } | null>(null);
  const [driveImagesInfo, setDriveImagesInfo] = useState<{
    count: number;
    folderId: string | null;
    folderName: string;
    folderWebViewLink?: string;
  } | null>(null);
  const [driveBusyFileId, setDriveBusyFileId] = useState<string | null>(null);

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Explicit confirmation modal state
  const [confirmModal, setConfirmModal] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => Promise<void>;
  } | null>(null);

  const jsonUploadInputRef = useRef<HTMLInputElement>(null);
  const sqlUploadInputRef = useRef<HTMLInputElement>(null);

  const loadBackupData = useCallback(async () => {
    setIsLoading(true);
    try {
      const [cfgRes, listRes] = await Promise.all([
        authFetch(`/api/vendor/system-backup/config?_t=${Date.now()}`, { cache: 'no-store' }),
        authFetch(`/api/vendor/system-backup/list?_t=${Date.now()}`, { cache: 'no-store' }),
      ]);

      if (cfgRes.ok) {
        const cfgData = await cfgRes.json();
        if (cfgData?.config) {
          const merged = { ...DEFAULT_CONFIG, ...cfgData.config };
          setConfig(merged);
          onAutoBackupStatusChange?.(Boolean(merged.enabled || merged.googleDriveEnabled));
        }
        if (cfgData?.emailChannel) setEmailChannel(cfgData.emailChannel);
        if (cfgData?.liveSummary) setLiveSummary(cfgData.liveSummary);
        setMysqlConnected(Boolean(cfgData?.mysqlConnected));
      }

      if (listRes.ok) {
        const listData = await listRes.json();
        if (Array.isArray(listData?.files)) {
          setFiles(listData.files);
        }
      }
    } catch (e: any) {
      setFeedback({
        type: 'error',
        text: e?.message || (isSw ? 'Imeshindwa kupakia taarifa za backup.' : 'Failed to load backup settings.'),
      });
    } finally {
      setIsLoading(false);
    }
  }, [isSw, onAutoBackupStatusChange]);

  const fetchDriveFiles = useCallback(
    async (accessToken: string, folderName?: string) => {
      setIsLoadingDriveFiles(true);
      setDriveError(null);
      try {
        const targetFolder = folderName || config.googleDriveFolderName || 'NexusPOS Backups';
        const [result, imgInfo] = await Promise.all([
          listDriveBackupFiles(accessToken, targetFolder),
          listDriveProductImagesInfo(accessToken, targetFolder, 'Product Images').catch(() => null),
        ]);
        setDriveFiles(result.files);
        if (imgInfo) setDriveImagesInfo(imgInfo);
      } catch (err: any) {
        if (err instanceof DriveInsufficientScopeError) {
          forceDriveConsentRef.current = true;
          setDriveToken(null);
          setNeedsAuth(true);
          setDriveAuthNotice(
            isSw
              ? 'Ruhusa ya Google Drive haikukubaliwa wakati wa kuingia. Bonyeza "Sign in with Google" tena, kisha hakikisha UMETIKI (✓) kiboksi cha Google Drive kwenye dirisha la ruhusa kabla ya kubonyeza Continue.'
              : 'Google Drive permission was not granted during sign-in. Click "Sign in with Google" again and make sure to CHECK (✓) the Google Drive permission box before clicking Continue.'
          );
        } else if (err instanceof DriveAuthExpiredError) {
          setDriveToken(null);
          setNeedsAuth(true);
          setDriveAuthNotice(
            isSw
              ? 'Muda wa muunganisho wa Google Drive umeisha. Tafadhali ingia tena na Google.'
              : 'Your Google Drive session expired. Please sign in with Google again.'
          );
        } else {
          setDriveError(err?.message || (isSw ? 'Imeshindwa kusoma faili za Google Drive.' : 'Failed to fetch Google Drive files.'));
        }
      } finally {
        setIsLoadingDriveFiles(false);
      }
    },
    [config.googleDriveFolderName, isSw]
  );

  // Initialize Firebase Google Drive Auth listener
  useEffect(() => {
    const unsubscribe = initGoogleDriveAuth(
      (signedInUser, accessToken) => {
        setDriveUser(signedInUser);
        setDriveReconnectUser(signedInUser);
        setDriveToken(accessToken);
        setNeedsAuth(false);
        setIsCheckingAuth(false);
        setDriveAuthNotice(null);
      },
      () => {
        setDriveUser(null);
        setDriveReconnectUser(null);
        setDriveToken(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      },
      (rememberedUser) => {
        setDriveUser(rememberedUser);
        setDriveReconnectUser(rememberedUser);
        setDriveToken(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      }
    );
    return unsubscribe;
  }, []);

  useEffect(() => {
    loadBackupData();
  }, [loadBackupData]);

  // Fetch real Google Drive files whenever signed in with a valid in-memory token
  useEffect(() => {
    if (!needsAuth && driveToken) {
      fetchDriveFiles(driveToken, config.googleDriveFolderName);
    }
  }, [needsAuth, driveToken, config.googleDriveFolderName, fetchDriveFiles]);

  // Listen for background automatic Google Drive backup completions
  useEffect(() => {
    const onDriveSyncDone = () => {
      loadBackupData();
      if (!needsAuth && driveToken) {
        fetchDriveFiles(driveToken, config.googleDriveFolderName);
      }
    };
    window.addEventListener('nexus-drive-backup-completed', onDriveSyncDone);
    return () => window.removeEventListener('nexus-drive-backup-completed', onDriveSyncDone);
  }, [loadBackupData, needsAuth, driveToken, config.googleDriveFolderName, fetchDriveFiles]);

  const handleGoogleDriveSignIn = async () => {
    setIsSigningInDrive(true);
    setDriveAuthNotice(null);
    setDriveError(null);
    try {
      const hintEmail =
        driveReconnectUser?.email ||
        config.googleDriveEmail.trim() ||
        config.email.trim() ||
        undefined;
      const result = await googleDriveSignIn(hintEmail, {
        forceConsent: forceDriveConsentRef.current,
      });
      forceDriveConsentRef.current = false;
      setDriveUser(result.user);
      setDriveReconnectUser(result.user);
      setDriveToken(result.accessToken);
      setNeedsAuth(false);

      // Save connected email in config automatically (non-secret metadata only)
      const connectedEmail = result.user.email || config.googleDriveEmail;
      if (connectedEmail && connectedEmail !== config.googleDriveEmail) {
        setConfig((prev) => ({ ...prev, googleDriveEmail: connectedEmail }));
        await authFetch('/api/vendor/system-backup/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ googleDriveEmail: connectedEmail }),
        }).catch(() => {});
      }

      window.dispatchEvent(new CustomEvent('nexus-drive-backup-config-updated'));
      await fetchDriveFiles(result.accessToken, config.googleDriveFolderName);
      setFeedback({
        type: 'success',
        text: isSw
          ? `Google Drive imeunganishwa kikamilifu (${connectedEmail || 'Google Account'})!`
          : `Connected to Google Drive (${connectedEmail || 'Google Account'})!`,
      });
    } catch (err: any) {
      console.error('Google Drive sign-in error:', err);
      setDriveAuthNotice(formatGoogleDriveAuthError(err, isSw));
    } finally {
      setIsSigningInDrive(false);
    }
  };

  const handleGoogleDriveSignInRedirect = async () => {
    setIsSigningInDrive(true);
    setDriveAuthNotice(null);
    setDriveError(null);
    try {
      const hintEmail =
        driveReconnectUser?.email ||
        config.googleDriveEmail.trim() ||
        config.email.trim() ||
        undefined;
      await googleDriveSignInRedirect(hintEmail, {
        forceConsent: forceDriveConsentRef.current,
      });
    } catch (err: any) {
      console.error('Google Drive redirect sign-in error:', err);
      setDriveAuthNotice(formatGoogleDriveAuthError(err, isSw));
      setIsSigningInDrive(false);
    }
  };

  const handleGoogleDriveSignOut = async () => {
    await googleDriveSignOut();
    forceDriveConsentRef.current = false;
    setDriveFiles([]);
    setDriveImagesInfo(null);
    setDriveToken(null);
    setDriveUser(null);
    setDriveReconnectUser(null);
    setNeedsAuth(true);
    setConfig((prev) => ({ ...prev, googleDriveEmail: '' }));
    await authFetch('/api/vendor/system-backup/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ googleDriveEmail: '' }),
    }).catch(() => {});
    setFeedback({
      type: 'success',
      text: isSw ? 'Muunganisho wa Google Drive umeondolewa.' : 'Disconnected from Google Drive.',
    });
  };

  const handleToggleDriveAutoBackup = async () => {
    const nextEnabled = !config.googleDriveEnabled;
    const prevEnabled = config.googleDriveEnabled;
    setConfig((prev) => ({ ...prev, googleDriveEnabled: nextEnabled }));
    setIsSavingDriveConfig(true);
    setFeedback(null);
    try {
      const res = await authFetch('/api/vendor/system-backup/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          googleDriveEnabled: nextEnabled,
          googleDriveEmail: (driveUser?.email || driveReconnectUser?.email || config.googleDriveEmail || '').trim(),
          googleDriveFolderName: config.googleDriveFolderName.trim() || 'NexusPOS Backups',
          googleDriveIntervalHours: config.googleDriveIntervalHours,
          googleDriveIncludeSql: config.googleDriveIncludeSql,
          googleDriveSyncImages: config.googleDriveSyncImages,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || (isSw ? 'Imeshindwa kuhifadhi hali ya Auto-Backup.' : 'Failed to save auto-backup toggle.'));
      }
      if (data.config) {
        const merged = { ...DEFAULT_CONFIG, ...data.config };
        setConfig(merged);
        onAutoBackupStatusChange?.(Boolean(merged.enabled || merged.googleDriveEnabled));
      } else {
        onAutoBackupStatusChange?.(Boolean(config.enabled || nextEnabled));
      }
      window.dispatchEvent(new CustomEvent('nexus-drive-backup-config-updated'));
      setFeedback({
        type: 'success',
        text: isSw
          ? nextEnabled
            ? `Google Drive Auto-Backup imewashwa na kuhifadhiwa (kila baada ya saa ${config.googleDriveIntervalHours})!`
            : 'Google Drive Auto-Backup imezimwa na kuhifadhiwa.'
          : nextEnabled
            ? `Google Drive Auto-Backup enabled and saved (every ${config.googleDriveIntervalHours} hour(s))!`
            : 'Google Drive Auto-Backup disabled and saved.',
      });
    } catch (err: any) {
      setConfig((prev) => ({ ...prev, googleDriveEnabled: prevEnabled }));
      setFeedback({ type: 'error', text: err?.message || 'Error updating Google Drive auto-backup.' });
    } finally {
      setIsSavingDriveConfig(false);
    }
  };

  const handleToggleServerAutoBackup = async () => {
    const nextEnabled = !config.enabled;
    const prevEnabled = config.enabled;
    setConfig((prev) => ({ ...prev, enabled: nextEnabled }));
    setIsSaving(true);
    setFeedback(null);
    try {
      const res = await authFetch('/api/vendor/system-backup/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled: nextEnabled,
          email: config.email.trim(),
          sendEmailOnBackup: config.sendEmailOnBackup,
          intervalHours: config.intervalHours,
          retentionCount: config.retentionCount,
          includeSqlCopy: config.includeSqlCopy,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || (isSw ? 'Imeshindwa kuhifadhi hali ya Seva Auto-Backup.' : 'Failed to save server auto-backup toggle.'));
      }
      if (data.config) {
        const merged = { ...DEFAULT_CONFIG, ...data.config };
        setConfig(merged);
        onAutoBackupStatusChange?.(Boolean(merged.enabled || merged.googleDriveEnabled));
      } else {
        onAutoBackupStatusChange?.(Boolean(nextEnabled || config.googleDriveEnabled));
      }
      if (data.emailChannel) setEmailChannel(data.emailChannel);
      setFeedback({
        type: 'success',
        text: isSw
          ? nextEnabled
            ? `Seva Auto-Backup imewashwa na kuhifadhiwa (kila baada ya saa ${config.intervalHours})!`
            : 'Seva Auto-Backup imezimwa na kuhifadhiwa.'
          : nextEnabled
            ? `Server Auto-Backup enabled and saved (every ${config.intervalHours} hour(s))!`
            : 'Server Auto-Backup disabled and saved.',
      });
    } catch (err: any) {
      setConfig((prev) => ({ ...prev, enabled: prevEnabled }));
      setFeedback({ type: 'error', text: err?.message || 'Error updating server auto-backup.' });
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveDriveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingDriveConfig(true);
    setFeedback(null);
    try {
      const res = await authFetch('/api/vendor/system-backup/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          googleDriveEnabled: config.googleDriveEnabled,
          googleDriveEmail: (driveUser?.email || config.googleDriveEmail || '').trim(),
          googleDriveFolderName: config.googleDriveFolderName.trim() || 'NexusPOS Backups',
          googleDriveIntervalHours: config.googleDriveIntervalHours,
          googleDriveIncludeSql: config.googleDriveIncludeSql,
          googleDriveSyncImages: config.googleDriveSyncImages,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || (isSw ? 'Imeshindwa kuhifadhi mipangilio ya Google Drive.' : 'Failed to save Google Drive settings.'));
      }
      if (data.config) {
        const merged = { ...DEFAULT_CONFIG, ...data.config };
        setConfig(merged);
        onAutoBackupStatusChange?.(Boolean(merged.enabled || merged.googleDriveEnabled));
      }
      window.dispatchEvent(new CustomEvent('nexus-drive-backup-config-updated'));
      setFeedback({
        type: 'success',
        text: isSw
          ? config.googleDriveEnabled
            ? `Automatic backup ya Google Drive imewashwa (kila baada ya saa ${config.googleDriveIntervalHours})!`
            : 'Mipangilio ya Google Drive imehifadhiwa.'
          : config.googleDriveEnabled
            ? `Automatic Google Drive backup enabled (every ${config.googleDriveIntervalHours} hour(s))!`
            : 'Google Drive settings saved.',
      });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Error saving Google Drive config.' });
    } finally {
      setIsSavingDriveConfig(false);
    }
  };

  const handleBackupToGoogleDriveNow = async () => {
    if (!driveToken) {
      setNeedsAuth(true);
      setDriveAuthNotice(
        isSw ? 'Tafadhali ingia na Google kwanza ili kupakia backup kwenye Google Drive.' : 'Please sign in with Google first.'
      );
      return;
    }
    setIsUploadingToDrive(true);
    setImageSyncProgress(null);
    setFeedback(null);
    setDriveError(null);
    try {
      const { jsonFile, sqlFile, imageSync } = await executeFullSystemDriveUpload({
        accessToken: driveToken,
        authFetchFn: authFetch,
        trigger: 'MANUAL',
        folderName: config.googleDriveFolderName || 'NexusPOS Backups',
        includeSql: config.googleDriveIncludeSql,
        syncImages: config.googleDriveSyncImages,
        connectedEmail: driveUser?.email || config.googleDriveEmail,
        onImageProgress: (done, total) => setImageSyncProgress({ done, total }),
      });

      await Promise.all([
        fetchDriveFiles(driveToken, config.googleDriveFolderName),
        loadBackupData(),
      ]);

      const imgMsgSw = imageSync
        ? ` • Picha za bidhaa: ${imageSync.uploadedCount} mpya zimepakiwa (${imageSync.skippedCount} tayari zilikuwepo) kwenye "Product Images".`
        : '';
      const imgMsgEn = imageSync
        ? ` • Product images: ${imageSync.uploadedCount} newly uploaded (${imageSync.skippedCount} already backed up) in "Product Images".`
        : '';

      setFeedback({
        type: 'success',
        text: isSw
          ? sqlFile
            ? `Database yote imepakiwa Google Drive (${jsonFile.name} & ${sqlFile.name})!${imgMsgSw}`
            : `Database yote imepakiwa Google Drive (${jsonFile.name})!${imgMsgSw}`
          : sqlFile
            ? `Uploaded full database backup to Google Drive (${jsonFile.name} & ${sqlFile.name})!${imgMsgEn}`
            : `Uploaded full database backup to Google Drive (${jsonFile.name})!${imgMsgEn}`,
      });
    } catch (err: any) {
      if (err instanceof DriveInsufficientScopeError) {
        setDriveToken(null);
        setNeedsAuth(true);
        setDriveAuthNotice(
          isSw
            ? 'Ruhusa ya Google Drive haikukubaliwa. Ingia tena na Google kisha tiki (✓) kiboksi cha Google Drive kabla ya kubonyeza Continue.'
            : 'Google Drive permission was not granted. Sign in again and check (✓) the Google Drive permission box before clicking Continue.'
        );
      } else if (err instanceof DriveAuthExpiredError) {
        setDriveToken(null);
        setNeedsAuth(true);
        setDriveAuthNotice(
          isSw
            ? 'Muda wa muunganisho wa Google Drive umeisha. Ingia tena na Google ili kuendelea.'
            : 'Google Drive session expired. Please sign in again.'
        );
      } else {
        setFeedback({ type: 'error', text: err?.message || 'Failed to upload backup to Google Drive.' });
      }
    } finally {
      setIsUploadingToDrive(false);
      setImageSyncProgress(null);
    }
  };

  const handleSyncProductImagesToDrive = async () => {
    if (!driveToken) {
      setNeedsAuth(true);
      setDriveAuthNotice(
        isSw ? 'Tafadhali ingia na Google kwanza ili kupakia picha za bidhaa kwenye Google Drive.' : 'Please sign in with Google first.'
      );
      return;
    }
    setIsSyncingDriveImages(true);
    setImageSyncProgress(null);
    setFeedback(null);
    setDriveError(null);
    try {
      const result = await syncProductImagesToDrive({
        accessToken: driveToken,
        authFetchFn: authFetch,
        parentFolderName: config.googleDriveFolderName || 'NexusPOS Backups',
        imagesFolderName: 'Product Images',
        onProgress: (done, total) => setImageSyncProgress({ done, total }),
      });
      await fetchDriveFiles(driveToken, config.googleDriveFolderName);

      setFeedback({
        type: 'success',
        text: isSw
          ? result.totalImages === 0
            ? 'Hakuna picha za bidhaa zilizopatikana kwenye mfumo bado.'
            : `Backup ya picha za bidhaa imekamilika! Picha ${result.uploadedCount} mpya zimepakiwa na ${result.skippedCount} tayari zilikuwepo kwenye "${config.googleDriveFolderName || 'NexusPOS Backups'} / Product Images".`
          : result.totalImages === 0
            ? 'No customer product images found in the system yet.'
            : `Product image backup complete! ${result.uploadedCount} new image(s) uploaded and ${result.skippedCount} already in "${config.googleDriveFolderName || 'NexusPOS Backups'} / Product Images".`,
      });
    } catch (err: any) {
      if (err instanceof DriveInsufficientScopeError) {
        setDriveToken(null);
        setNeedsAuth(true);
        setDriveAuthNotice(
          isSw
            ? 'Ruhusa ya Google Drive haikukubaliwa. Ingia tena na Google kisha tiki (✓) kiboksi cha Google Drive kabla ya kubonyeza Continue.'
            : 'Google Drive permission was not granted. Sign in again and check (✓) the Google Drive permission box before clicking Continue.'
        );
      } else if (err instanceof DriveAuthExpiredError) {
        setDriveToken(null);
        setNeedsAuth(true);
        setDriveAuthNotice(
          isSw
            ? 'Muda wa muunganisho wa Google Drive umeisha. Ingia tena na Google ili kuendelea.'
            : 'Google Drive session expired. Please sign in again.'
        );
      } else {
        setFeedback({ type: 'error', text: err?.message || 'Failed to sync product images to Google Drive.' });
      }
    } finally {
      setIsSyncingDriveImages(false);
      setImageSyncProgress(null);
    }
  };

  const handleDownloadFromDrive = async (file: DriveBackupFile) => {
    if (!driveToken) {
      setNeedsAuth(true);
      return;
    }
    setDriveBusyFileId(file.id);
    setFeedback(null);
    try {
      const content = await downloadDriveBackupContent(driveToken, file.id);
      const blob = new Blob([content], { type: file.mimeType || 'application/octet-stream' });
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = file.name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(objUrl), 2000);
      setFeedback({
        type: 'success',
        text: isSw ? `Faili "${file.name}" limepakuliwa kutoka Google Drive.` : `Downloaded "${file.name}" from Google Drive.`,
      });
    } catch (err: any) {
      if (err instanceof DriveAuthExpiredError) {
        setDriveToken(null);
        setNeedsAuth(true);
      } else {
        setFeedback({ type: 'error', text: err?.message || 'Download from Drive failed.' });
      }
    } finally {
      setDriveBusyFileId(null);
    }
  };

  const handleRestoreFromDrive = (file: DriveBackupFile) => {
    setConfirmModal({
      title: isSw ? 'Rejesha Database Yote Kutoka Google Drive?' : 'Restore Entire System From Google Drive?',
      message: isSw
        ? `Je, una uhakika unataka kurejesha database ya mfumo mzima kutoka kwenye faili "${file.name}" (${formatBytes(file.size)}) lililopo Google Drive? Nakala ya tahadhari ya data za sasa itahifadhiwa kwanza kwenye seva.`
        : `Are you sure you want to restore the entire system database from "${file.name}" (${formatBytes(file.size)}) stored in Google Drive? A safety pre-restore backup will be created automatically first.`,
      confirmLabel: isSw ? 'Ndio, Rejesha Kutoka Drive' : 'Yes, Restore From Drive',
      danger: true,
      onConfirm: async () => {
        if (!driveToken) {
          setNeedsAuth(true);
          throw new Error(isSw ? 'Ingia tena na Google kwanza.' : 'Please sign in with Google again.');
        }
        setDriveBusyFileId(file.id);
        try {
          const content = await downloadDriveBackupContent(driveToken, file.id);
          const isSql = file.name.toLowerCase().endsWith('.sql');
          if (isSql) {
            await executeRestoreRequest({ sql: content });
          } else {
            let parsed: any;
            try {
              parsed = JSON.parse(content);
            } catch {
              throw new Error(isSw ? 'Faili la JSON kutoka Google Drive si sahihi.' : 'Invalid JSON backup file from Google Drive.');
            }
            await executeRestoreRequest({ backup: parsed });
          }
        } catch (err: any) {
          if (err instanceof DriveAuthExpiredError) {
            setDriveToken(null);
            setNeedsAuth(true);
          }
          throw err;
        } finally {
          setDriveBusyFileId(null);
        }
      },
    });
  };

  const handleDeleteFromDrive = (file: DriveBackupFile) => {
    setConfirmModal({
      title: isSw ? 'Futa Faili Kwenye Google Drive?' : 'Delete File From Google Drive?',
      message: isSw
        ? `Je, una uhakika unataka kufuta kabisa faili "${file.name}" (${formatBytes(file.size)}) kutoka kwenye Google Drive yako? Hatua hii haiwezi kutenguliwa.`
        : `Are you sure you want to permanently delete "${file.name}" (${formatBytes(file.size)}) from your Google Drive? This action cannot be undone.`,
      confirmLabel: isSw ? 'Ndio, Futa Kwenye Drive' : 'Yes, Delete From Drive',
      danger: true,
      onConfirm: async () => {
        if (!driveToken) {
          setNeedsAuth(true);
          throw new Error(isSw ? 'Ingia tena na Google kwanza.' : 'Please sign in with Google again.');
        }
        setDriveBusyFileId(file.id);
        try {
          await deleteDriveBackupFile(driveToken, file.id);
          await fetchDriveFiles(driveToken, config.googleDriveFolderName);
          setFeedback({
            type: 'success',
            text: isSw ? `Faili "${file.name}" limefutwa kutoka Google Drive.` : `Deleted "${file.name}" from Google Drive.`,
          });
        } catch (err: any) {
          if (err instanceof DriveAuthExpiredError) {
            setDriveToken(null);
            setNeedsAuth(true);
          }
          throw err;
        } finally {
          setDriveBusyFileId(null);
        }
      },
    });
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setFeedback(null);
    try {
      const res = await authFetch('/api/vendor/system-backup/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled: config.enabled,
          email: config.email.trim(),
          sendEmailOnBackup: config.sendEmailOnBackup,
          intervalHours: config.intervalHours,
          retentionCount: config.retentionCount,
          includeSqlCopy: config.includeSqlCopy,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || (isSw ? 'Imeshindwa kuhifadhi mipangilio.' : 'Failed to save configuration.'));
      }
      if (data.config) {
        const merged = { ...DEFAULT_CONFIG, ...data.config };
        setConfig(merged);
        onAutoBackupStatusChange?.(Boolean(merged.enabled || merged.googleDriveEnabled));
      }
      if (data.emailChannel) setEmailChannel(data.emailChannel);
      setFeedback({
        type: 'success',
        text: data.message || (isSw ? 'Mipangilio imehifadhiwa kikamilifu.' : 'Backup schedule saved successfully.'),
      });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Error saving settings.' });
    } finally {
      setIsSaving(false);
    }
  };

  const handleRunBackupNow = async () => {
    setIsRunningBackup(true);
    setFeedback(null);
    try {
      const res = await authFetch('/api/vendor/system-backup/run', { method: 'POST' });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || (isSw ? 'Imeshindwa kutengeneza backup.' : 'Failed to create backup.'));
      }
      if (data.config) {
        const merged = { ...DEFAULT_CONFIG, ...data.config };
        setConfig(merged);
        onAutoBackupStatusChange?.(Boolean(merged.enabled || merged.googleDriveEnabled));
      }
      if (Array.isArray(data.files)) setFiles(data.files);
      const emailNote = data.emailResult?.message ? ` • ${data.emailResult.message}` : '';
      setFeedback({
        type: 'success',
        text: `${data.message || (isSw ? 'Backup imekamilika!' : 'Backup completed!')}${emailNote}`,
      });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Backup failed.' });
    } finally {
      setIsRunningBackup(false);
    }
  };

  const triggerDownload = async (url: string, fallbackName: string, key: string) => {
    setIsDownloading(key);
    setFeedback(null);
    try {
      const res = await authFetch(url);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || err.message || (isSw ? 'Imeshindwa kupakua faili.' : 'Failed to download file.'));
      }
      const blob = await res.blob();
      const disp = res.headers.get('Content-Disposition') || '';
      const match = disp.match(/filename="?([^"]+)"?/i);
      const filename = match?.[1] || fallbackName;
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(objUrl), 2000);
      setFeedback({
        type: 'success',
        text: isSw
          ? `Faili "${filename}" limepakuliwa kikamilifu.`
          : `Downloaded "${filename}" successfully.`,
      });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Download failed.' });
    } finally {
      setIsDownloading(null);
    }
  };

  const executeRestoreRequest = async (bodyPayload: Record<string, any>) => {
    setIsRestoring(true);
    setFeedback(null);
    try {
      const res = await authFetch('/api/vendor/system-backup/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyPayload),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || (isSw ? 'Imeshindwa kurejesha database.' : 'Failed to restore database.'));
      }
      if (Array.isArray(data.files)) setFiles(data.files);
      setFeedback({
        type: 'success',
        text:
          data.message ||
          (isSw
            ? 'Database ya mfumo mzima imerejeshwa kikamilifu!'
            : 'Full system database restored successfully!'),
      });
      await loadBackupData();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Restore failed.' });
    } finally {
      setIsRestoring(false);
    }
  };

  const handleUploadJSONFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setConfirmModal({
      title: isSw ? 'Thibitisha Kurejesha Database Yote (.JSON)?' : 'Confirm Full-System Restore (.JSON)?',
      message: isSw
        ? `Unakaribia kupakia faili "${file.name}" (${formatBytes(file.size)}) na kurejesha data za mfumo mzima (biashara zote, bidhaa, mauzo na mipangilio). Mfumo utatengeneza nakala ya tahadhari (Pre-Restore Backup) kiotomatiki kabla ya kurejesha.`
        : `You are about to restore the entire system database from "${file.name}" (${formatBytes(file.size)}), covering all tenants, products, sales, and platform settings. A safety pre-restore snapshot will be saved automatically first.`,
      confirmLabel: isSw ? 'Ndio, Rejesha Mfumo Mzima' : 'Yes, Restore Full System',
      danger: true,
      onConfirm: async () => {
        const text = await file.text();
        let parsed: any;
        try {
          parsed = JSON.parse(text);
        } catch {
          throw new Error(isSw ? 'Faili hili la JSON haliko katika muundo sahihi.' : 'Invalid JSON file format.');
        }
        await executeRestoreRequest({ backup: parsed });
      },
    });
  };

  const handleUploadSQLFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setConfirmModal({
      title: isSw ? 'Thibitisha Kupakia Database Yote (.SQL)?' : 'Confirm Full-System SQL Import (.SQL)?',
      message: isSw
        ? `Unakaribia kupakia faili "${file.name}" (${formatBytes(file.size)}) na kuingiza data za mfumo mzima kwa usalama. Nakala ya tahadhari (Pre-Restore Backup) itahifadhiwa kwanza kabla ya mabadiliko yoyote.`
        : `You are about to import "${file.name}" (${formatBytes(file.size)}) into the entire system database safely. A pre-restore safety snapshot will be saved automatically first.`,
      confirmLabel: isSw ? 'Ndio, Pakia Faili ya SQL' : 'Yes, Import SQL File',
      danger: true,
      onConfirm: async () => {
        const sqlText = await file.text();
        if (!sqlText.trim()) {
          throw new Error(isSw ? 'Faili la SQL ni tupu.' : 'SQL file is empty.');
        }
        await executeRestoreRequest({ sql: sqlText });
      },
    });
  };

  const handleRestoreFromSnapshot = (file: SavedBackupFile) => {
    setConfirmModal({
      title: isSw ? 'Rejesha Kutoka Nakala Iliyohifadhiwa?' : 'Restore From Saved Server Backup?',
      message: isSw
        ? `Je, una uhakika unataka kurejesha database ya mfumo mzima kutoka kwenye "${file.filename}" (${formatBytes(file.sizeBytes)})? Nakala ya tahadhari ya hali ya sasa itahifadhiwa kwanza.`
        : `Are you sure you want to restore the entire system database from "${file.filename}" (${formatBytes(file.sizeBytes)})? A safety backup of the current state will be created automatically first.`,
      confirmLabel: isSw ? 'Ndio, Rejesha Sasa' : 'Yes, Restore Now',
      danger: true,
      onConfirm: async () => {
        await executeRestoreRequest({ snapshotFilename: file.filename });
      },
    });
  };

  const handleDeleteSnapshot = (file: SavedBackupFile) => {
    setConfirmModal({
      title: isSw ? 'Futa Faili la Backup?' : 'Delete Backup File?',
      message: isSw
        ? `Je, unataka kufuta kabisa faili "${file.filename}" (${formatBytes(file.sizeBytes)}) kutoka kwenye seva? Hatua hii haiwezi kutenguliwa.`
        : `Permanently delete "${file.filename}" (${formatBytes(file.sizeBytes)}) from the server? This action cannot be undone.`,
      confirmLabel: isSw ? 'Ndio, Futa Faili' : 'Yes, Delete File',
      danger: true,
      onConfirm: async () => {
        setDeletingFilename(file.filename);
        try {
          const res = await authFetch(
            `/api/vendor/system-backup/file/${encodeURIComponent(file.filename)}`,
            { method: 'DELETE' }
          );
          const data = await res.json();
          if (!res.ok || !data?.success) {
            throw new Error(data?.error || 'Failed to delete file.');
          }
          if (Array.isArray(data.files)) setFiles(data.files);
          setFeedback({
            type: 'success',
            text: data.message || (isSw ? 'Faili limefutwa.' : 'Backup file deleted.'),
          });
        } finally {
          setDeletingFilename(null);
        }
      },
    });
  };

  const totalBackupBytes = files.reduce((sum, f) => sum + f.sizeBytes, 0);

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 sm:p-7 border border-gray-200 dark:border-slate-800 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-gray-100 dark:border-slate-800">
          <div className="flex items-start gap-3.5">
            <div className="p-3 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white shadow-md shadow-blue-500/20 shrink-0">
              <Database className="w-6 h-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-black text-gray-900 dark:text-white tracking-tight">
                  {isSw ? 'Google Drive & Backup ya Mfumo Mzima' : 'Google Drive & Full-System Database Backup'}
                </h2>
                <span
                  className={`px-2.5 py-0.5 text-[11px] font-black rounded-full uppercase ${
                    !needsAuth
                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                      : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                  }`}
                >
                  {!needsAuth
                    ? isSw
                      ? 'GOOGLE DRIVE: IMEUNGANISHWA'
                      : 'GOOGLE DRIVE: CONNECTED'
                    : isSw
                      ? 'GOOGLE DRIVE: HAIJAUNGANISHWA'
                      : 'GOOGLE DRIVE: NOT CONNECTED'}
                </span>
                <span
                  className={`px-2.5 py-0.5 text-[11px] font-bold rounded-full ${
                    mysqlConnected
                      ? 'bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                      : 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                  }`}
                >
                  {mysqlConnected ? 'MySQL + JSON Active' : 'JSON Storage Active'}
                </span>
              </div>
              <p className="text-xs sm:text-sm text-gray-500 dark:text-gray-400 mt-1">
                {isSw
                  ? 'Unganisha Google Drive kwa automatic backup ya database ya mfumo mzima, au pakua (download) na pakia (upload) database ya biashara zote.'
                  : 'Connect Google Drive for automatic scheduled database backups, or download and upload the entire multi-tenant system database.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleRunBackupNow}
              disabled={isRunningBackup || isRestoring}
              className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold shadow-sm flex items-center gap-2 transition-all active:scale-95 disabled:opacity-60 cursor-pointer"
            >
              {isRunningBackup ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
              <span>{isSw ? 'Backup Kwenye Seva' : 'Server Backup Now'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                loadBackupData();
                if (!needsAuth && driveToken) fetchDriveFiles(driveToken, config.googleDriveFolderName);
              }}
              disabled={isLoading || isLoadingDriveFiles}
              className="px-3.5 py-2.5 rounded-xl bg-gray-100 hover:bg-gray-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-gray-700 dark:text-gray-200 text-xs sm:text-sm font-bold flex items-center gap-2 transition-all cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading || isLoadingDriveFiles ? 'animate-spin' : ''}`} />
              <span>{isSw ? 'Onyesha Upya' : 'Refresh'}</span>
            </button>
          </div>
        </div>

        {/* Live Full-System Scope Stats */}
        {liveSummary && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7 gap-3 pt-5">
            <div className="p-3.5 rounded-2xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900/40">
              <div className="flex items-center gap-1.5 text-blue-600 dark:text-blue-400 text-xs font-bold mb-1">
                <Building2 className="w-3.5 h-3.5" />
                <span>{isSw ? 'Biashara' : 'Tenants'}</span>
              </div>
              <div className="text-xl font-black text-gray-900 dark:text-white">{liveSummary.tenantsCount}</div>
              <div className="text-[11px] text-gray-500 dark:text-gray-400">
                {liveSummary.partitionsCount} {isSw ? 'sehemu' : 'partitions'}
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-100 dark:border-indigo-900/40">
              <div className="flex items-center gap-1.5 text-indigo-600 dark:text-indigo-400 text-xs font-bold mb-1">
                <ShoppingBag className="w-3.5 h-3.5" />
                <span>{isSw ? 'Bidhaa Zote' : 'Total Products'}</span>
              </div>
              <div className="text-xl font-black text-gray-900 dark:text-white">
                {liveSummary.totalProducts.toLocaleString()}
              </div>
              <div className="text-[11px] text-gray-500 dark:text-gray-400">{isSw ? 'Biashara zote' : 'All stores'}</div>
            </div>

            <div className="p-3.5 rounded-2xl bg-pink-50/70 dark:bg-pink-950/30 border border-pink-100 dark:border-pink-900/40">
              <div className="flex items-center gap-1.5 text-pink-600 dark:text-pink-400 text-xs font-bold mb-1">
                <ImageIcon className="w-3.5 h-3.5" />
                <span>{isSw ? 'Picha za Bidhaa' : 'Product Images'}</span>
              </div>
              <div className="text-xl font-black text-gray-900 dark:text-white">
                {(liveSummary.totalProductImages ?? liveSummary.uploadedImagesCount ?? 0).toLocaleString()}
              </div>
              <div className="text-[11px] text-gray-500 dark:text-gray-400">
                {formatBytes(liveSummary.uploadedImagesBytes || 0)}
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-100 dark:border-emerald-900/40">
              <div className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 text-xs font-bold mb-1">
                <Receipt className="w-3.5 h-3.5" />
                <span>{isSw ? 'Mauzo Yote' : 'Total Sales'}</span>
              </div>
              <div className="text-xl font-black text-gray-900 dark:text-white">
                {liveSummary.totalSales.toLocaleString()}
              </div>
              <div className="text-[11px] text-gray-500 dark:text-gray-400">{isSw ? 'Rekodi za risiti' : 'Receipts'}</div>
            </div>

            <div className="p-3.5 rounded-2xl bg-purple-50/70 dark:bg-purple-950/30 border border-purple-100 dark:border-purple-900/40">
              <div className="flex items-center gap-1.5 text-purple-600 dark:text-purple-400 text-xs font-bold mb-1">
                <Users className="w-3.5 h-3.5" />
                <span>{isSw ? 'Wateja & Staff' : 'Customers & Staff'}</span>
              </div>
              <div className="text-xl font-black text-gray-900 dark:text-white">
                {(liveSummary.totalCustomers + liveSummary.totalUsers).toLocaleString()}
              </div>
              <div className="text-[11px] text-gray-500 dark:text-gray-400">
                {liveSummary.totalUsers} {isSw ? 'watumiaji' : 'users'}
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-100 dark:border-sky-900/40">
              <div className="flex items-center gap-1.5 text-sky-600 dark:text-sky-400 text-xs font-bold mb-1">
                <Cloud className="w-3.5 h-3.5" />
                <span>Google Drive</span>
              </div>
              <div className="text-xl font-black text-gray-900 dark:text-white">
                {!needsAuth ? driveFiles.length : '—'}
              </div>
              <div className="text-[11px] text-gray-500 dark:text-gray-400 truncate">
                {!needsAuth
                  ? `${driveImagesInfo?.count ?? 0} ${isSw ? 'picha Drive' : 'images on Drive'}`
                  : isSw
                    ? 'Ingia kuona faili'
                    : 'Sign in to view'}
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-100 dark:border-amber-900/40">
              <div className="flex items-center gap-1.5 text-amber-600 dark:text-amber-400 text-xs font-bold mb-1">
                <HardDrive className="w-3.5 h-3.5" />
                <span>{isSw ? 'Nakala za Seva' : 'Server Backups'}</span>
              </div>
              <div className="text-xl font-black text-gray-900 dark:text-white">{files.length}</div>
              <div className="text-[11px] text-gray-500 dark:text-gray-400">{formatBytes(totalBackupBytes)}</div>
            </div>
          </div>
        )}
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`p-4 rounded-2xl border flex items-start justify-between gap-3 text-sm font-medium ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 border-rose-200 text-rose-800 dark:bg-rose-950/40 dark:border-rose-800 dark:text-rose-200'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* ========================================================================= */}
      {/* GOOGLE DRIVE AUTOMATIC BACKUP & CLOUD RESTORE SECTION                     */}
      {/* ========================================================================= */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 sm:p-7 border border-blue-200/80 dark:border-blue-900/50 shadow-sm space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-gray-100 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-gradient-to-br from-sky-500 to-blue-600 text-white shadow-sm">
              <UploadCloud className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-black text-gray-900 dark:text-white">
                {isSw ? 'Google Drive Automatic Backup (Wingu)' : 'Google Drive Cloud Automatic Backup'}
              </h3>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {isSw
                  ? 'Hifadhi nakala ya database ya mfumo mzima moja kwa moja kwenye Google Drive yako na ratiba ya kurudia kiotomatiki.'
                  : 'Back up the entire Nexus POS database directly to your Google Drive folder automatically on a schedule.'}
              </p>
            </div>
          </div>

          {!isCheckingAuth && !needsAuth && driveUser && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleBackupToGoogleDriveNow}
                disabled={isUploadingToDrive || isSyncingDriveImages || isRestoring}
                className="px-4 py-2.5 rounded-xl bg-[#007AFF] hover:bg-blue-600 text-white text-xs sm:text-sm font-bold shadow-sm flex items-center gap-2 transition-all active:scale-95 disabled:opacity-60 cursor-pointer"
              >
                {isUploadingToDrive ? <RefreshCw className="w-4 h-4 animate-spin" /> : <UploadCloud className="w-4 h-4" />}
                <span>
                  {isUploadingToDrive && imageSyncProgress && imageSyncProgress.total > 0
                    ? isSw
                      ? `Inapakia picha ${imageSyncProgress.done}/${imageSyncProgress.total}...`
                      : `Uploading images ${imageSyncProgress.done}/${imageSyncProgress.total}...`
                    : isSw
                      ? 'Pakia Backup Google Drive Sasa'
                      : 'Back Up to Google Drive Now'}
                </span>
              </button>
              <button
                type="button"
                onClick={handleSyncProductImagesToDrive}
                disabled={isSyncingDriveImages || isUploadingToDrive || isRestoring}
                className="px-3.5 py-2.5 rounded-xl bg-pink-600 hover:bg-pink-700 text-white text-xs sm:text-sm font-bold shadow-sm flex items-center gap-2 transition-all active:scale-95 disabled:opacity-60 cursor-pointer"
              >
                {isSyncingDriveImages ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ImageIcon className="w-4 h-4" />}
                <span>
                  {isSyncingDriveImages && imageSyncProgress && imageSyncProgress.total > 0
                    ? isSw
                      ? `Picha ${imageSyncProgress.done}/${imageSyncProgress.total}...`
                      : `Images ${imageSyncProgress.done}/${imageSyncProgress.total}...`
                    : isSw
                      ? 'Sync Picha za Bidhaa'
                      : 'Sync Product Images'}
                </span>
              </button>
              <button
                type="button"
                onClick={handleGoogleDriveSignOut}
                className="px-3 py-2.5 rounded-xl bg-gray-100 hover:bg-gray-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-gray-700 dark:text-gray-300 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>{isSw ? 'Ondoa' : 'Sign Out'}</span>
              </button>
            </div>
          )}
        </div>

        {/* Auth Checking State */}
        {isCheckingAuth ? (
          <div className="py-10 flex flex-col items-center justify-center gap-3 text-gray-500 dark:text-gray-400">
            <RefreshCw className="w-6 h-6 animate-spin text-[#007AFF]" />
            <span className="text-xs font-semibold">
              {isSw ? 'Inakagua muunganisho wa Google Drive...' : 'Checking Google Drive connection...'}
            </span>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Reconnect / Connect Banner when in-memory token is missing */}
            {needsAuth && (driveReconnectUser?.email || config.googleDriveEmail.trim() ? (
              <div className="rounded-2xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-full bg-amber-100 dark:bg-amber-900/50 text-amber-700 dark:text-amber-300 font-black text-sm flex items-center justify-center uppercase shrink-0">
                    {(driveReconnectUser?.email || config.googleDriveEmail || 'G').slice(0, 1)}
                  </div>
                  <div className="space-y-1">
                    <div className="text-sm font-extrabold text-gray-900 dark:text-white">
                      {isSw ? 'Akaunti ya Google Drive imetambuliwa — thibitisha tena kipindi hiki' : 'Google Drive account linked — resume access for this session'}
                    </div>
                    <p className="text-xs text-gray-600 dark:text-gray-300">
                      <span className="font-semibold text-gray-900 dark:text-white">{driveReconnectUser?.email || config.googleDriveEmail}</span>{' '}
                      {isSw
                        ? '• Kwa usalama wa kivinjari, token ya Google Drive husafishwa ukurasa ukipakiwa upya. Mipangilio yako ya Auto-Backup imehifadhiwa; bonyeza "Unganisha Tena" kuendelea kupakia/kuona faili.'
                        : '• For browser security, the live Google Drive access token clears on page refresh. Your Auto-Backup schedule remains saved; click "Reconnect Google Drive" to resume syncing or browsing files.'}
                    </p>
                    {driveAuthNotice && (
                      <p className="text-xs font-semibold text-rose-700 dark:text-rose-300 pt-1">
                        {driveAuthNotice}
                      </p>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleGoogleDriveSignIn}
                    disabled={isSigningInDrive}
                    className="px-4 py-2.5 rounded-xl bg-white hover:bg-gray-50 text-[#1F1F1F] border border-gray-300 shadow-sm text-xs sm:text-sm font-bold flex items-center gap-2 cursor-pointer disabled:opacity-60"
                  >
                    {isSigningInDrive ? (
                      <RefreshCw className="w-4 h-4 animate-spin text-[#4285F4]" />
                    ) : (
                      <RefreshCw className="w-4 h-4 text-[#007AFF]" />
                    )}
                    <span>{isSw ? 'Unganisha Tena Google Drive' : 'Reconnect Google Drive'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleGoogleDriveSignOut}
                    className="px-3 py-2.5 rounded-xl bg-gray-100 hover:bg-gray-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-gray-700 dark:text-gray-300 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>{isSw ? 'Badili' : 'Disconnect'}</span>
                  </button>
                </div>
              </div>
            ) : (
              /* Signed-Out Connect Screen (No Fake/Mocked Data) */
              <div className="rounded-2xl bg-gradient-to-br from-blue-50/80 via-sky-50/50 to-indigo-50/60 dark:from-slate-800/80 dark:via-slate-800/50 dark:to-blue-950/30 border border-blue-200/70 dark:border-slate-700 p-6 sm:p-8">
                <div className="max-w-xl mx-auto text-center space-y-5">
                  <div className="w-14 h-14 rounded-2xl bg-white dark:bg-slate-900 shadow-sm border border-blue-100 dark:border-slate-700 flex items-center justify-center mx-auto">
                    <Cloud className="w-7 h-7 text-[#007AFF]" />
                  </div>

                  <div className="space-y-1.5">
                    <h4 className="text-lg font-black text-gray-900 dark:text-white">
                      {isSw ? 'Unganisha Google Drive Yako' : 'Connect Your Google Drive'}
                    </h4>
                    <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-300 leading-relaxed">
                      {isSw
                        ? 'Kuunganisha Google Drive kunawezesha Nexus POS kuunda folda ya "NexusPOS Backups", kupakia backup ya database ya mfumo mzima kiotomatiki, kupakua na kurejesha faili za backup moja kwa moja kutoka Drive yako.'
                        : 'Connecting Google Drive unlocks automatic full-system database backups into your "NexusPOS Backups" folder, plus direct download and one-click restore from Google Drive.'}
                    </p>
                  </div>

                  {/* Optional Gmail Hint Input */}
                  <div className="max-w-sm mx-auto text-left space-y-1.5">
                    <label className="block text-xs font-bold text-gray-700 dark:text-gray-300">
                      {isSw ? 'Email yako ya Google (Gmail)' : 'Your Google Email Address'}
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="email"
                        value={config.googleDriveEmail}
                        onChange={(e) => setConfig((prev) => ({ ...prev, googleDriveEmail: e.target.value }))}
                        placeholder="mfano@gmail.com"
                        className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 text-sm text-gray-900 dark:text-white focus:ring-2 focus:ring-[#007AFF] outline-none"
                      />
                    </div>
                  </div>

                  {driveAuthNotice && (
                    <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200 font-medium">
                      {driveAuthNotice}
                    </div>
                  )}

                  {/* Official-style Sign in with Google Button */}
                  <div className="pt-1 flex flex-col items-center gap-2.5">
                    <button
                      type="button"
                      onClick={handleGoogleDriveSignIn}
                      disabled={isSigningInDrive}
                      className="inline-flex items-center justify-center gap-3 px-6 py-3 rounded-full bg-white hover:bg-gray-50 active:bg-gray-100 text-[#1F1F1F] border border-[#747775]/40 shadow-sm hover:shadow transition-all font-medium text-sm cursor-pointer disabled:opacity-60"
                    >
                      {isSigningInDrive ? (
                        <RefreshCw className="w-5 h-5 animate-spin text-[#4285F4]" />
                      ) : (
                        <svg
                          version="1.1"
                          xmlns="http://www.w3.org/2000/svg"
                          viewBox="0 0 48 48"
                          className="w-5 h-5 block shrink-0"
                        >
                          <path
                            fill="#EA4335"
                            d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                          />
                          <path
                            fill="#4285F4"
                            d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                          />
                          <path
                            fill="#FBBC05"
                            d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                          />
                          <path
                            fill="#34A853"
                            d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                          />
                          <path fill="none" d="M0 0h48v48H0z" />
                        </svg>
                      )}
                      <span>Sign in with Google</span>
                    </button>

                    {typeof window !== 'undefined' && window.self === window.top && (
                      <button
                        type="button"
                        onClick={handleGoogleDriveSignInRedirect}
                        disabled={isSigningInDrive}
                        className="text-xs font-bold text-[#007AFF] hover:underline disabled:opacity-60 cursor-pointer"
                      >
                        {isSw ? 'Pop-up imezuiwa? Ingia Bila Pop-up (Redirect)' : 'Pop-up blocked? Sign in without Pop-up (Redirect)'}
                      </button>
                    )}

                    <p className="text-[11px] text-gray-500 dark:text-gray-400 max-w-md">
                      {isSw
                        ? 'Kumbuka: Kwenye dirisha la ruhusa la Google, hakikisha umetiki (✓) kiboksi cha Google Drive kabla ya kubonyeza Continue.'
                        : 'Tip: On Google’s permission screen, make sure to check (✓) the Google Drive access box before clicking Continue.'}
                    </p>

                    {config.googleDriveLastSyncAt && (
                      <p className="text-[11px] text-gray-500 dark:text-gray-400">
                        {isSw ? 'Sync ya mwisho ya Drive:' : 'Last Drive sync:'} {formatDateTime(config.googleDriveLastSyncAt)}
                        {config.googleDriveLastSyncFile ? ` (${config.googleDriveLastSyncFile})` : ''}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            ))}

            {/* Connected Account & Auto-Backup Schedule Form (Always visible so saved state persists across refresh) */}
            <form
              onSubmit={handleSaveDriveConfig}
              className="p-5 rounded-2xl bg-sky-50/60 dark:bg-slate-800/60 border border-sky-200/70 dark:border-slate-700 space-y-5"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-[#007AFF] text-white font-black text-sm flex items-center justify-center uppercase shrink-0">
                    {(driveUser?.email || driveReconnectUser?.email || config.googleDriveEmail || 'G').slice(0, 1)}
                  </div>
                  <div>
                    <div className="text-sm font-extrabold text-gray-900 dark:text-white">
                      {driveUser?.displayName || driveReconnectUser?.displayName || 'Google Drive Account'}
                    </div>
                    <div className="text-xs text-gray-600 dark:text-gray-300 font-medium">
                      {driveUser?.email || driveReconnectUser?.email || config.googleDriveEmail || (isSw ? 'Haijaunganishwa bado' : 'Not connected yet')}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={isSavingDriveConfig}
                  onClick={handleToggleDriveAutoBackup}
                  className={`px-4 py-2 rounded-xl font-bold text-xs flex items-center gap-2 transition-all cursor-pointer border disabled:opacity-60 ${
                    config.googleDriveEnabled
                      ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                      : 'bg-white dark:bg-slate-900 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-slate-700'
                  }`}
                >
                  {isSavingDriveConfig ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Power className="w-3.5 h-3.5" />}
                  <span>
                    {config.googleDriveEnabled
                      ? isSw
                        ? 'Google Drive Auto-Backup: IMEWASHWA'
                        : 'Drive Auto-Backup: ENABLED'
                      : isSw
                        ? 'Google Drive Auto-Backup: IMEZIMWA'
                        : 'Drive Auto-Backup: DISABLED'}
                  </span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-gray-700 dark:text-gray-300">
                    {isSw ? 'Jina la Folda Kwenye Google Drive' : 'Google Drive Folder Name'}
                  </label>
                  <div className="relative">
                    <FolderOpen className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={config.googleDriveFolderName}
                      onChange={(e) => setConfig((prev) => ({ ...prev, googleDriveFolderName: e.target.value }))}
                      placeholder="NexusPOS Backups"
                      className="w-full pl-9 pr-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 text-xs sm:text-sm font-semibold text-gray-900 dark:text-white focus:ring-2 focus:ring-[#007AFF] outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-gray-700 dark:text-gray-300">
                    {isSw ? 'Muda wa Kurudia Auto-Backup (Drive)' : 'Drive Auto-Backup Interval'}
                  </label>
                  <select
                    value={config.googleDriveIntervalHours}
                    onChange={(e) =>
                      setConfig((prev) => ({ ...prev, googleDriveIntervalHours: Number(e.target.value) || 24 }))
                    }
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 text-xs sm:text-sm font-semibold text-gray-900 dark:text-white focus:ring-2 focus:ring-[#007AFF] outline-none"
                  >
                    {INTERVAL_OPTIONS.map((opt) => (
                      <option key={opt.hours} value={opt.hours}>
                        {isSw ? opt.labelSw : opt.labelEn}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col justify-end gap-2">
                  <label className="flex items-center gap-2 text-xs font-semibold text-gray-700 dark:text-gray-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.googleDriveSyncImages}
                      onChange={(e) => setConfig((prev) => ({ ...prev, googleDriveSyncImages: e.target.checked }))}
                      className="w-4 h-4 rounded accent-pink-600"
                    />
                    <span>
                      {isSw
                        ? 'Pakia pia picha za bidhaa kwenye folda ya "Product Images"'
                        : 'Also sync customer product images to "Product Images" folder'}
                    </span>
                  </label>
                  <label className="flex items-center gap-2 text-xs font-semibold text-gray-700 dark:text-gray-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.googleDriveIncludeSql}
                      onChange={(e) => setConfig((prev) => ({ ...prev, googleDriveIncludeSql: e.target.checked }))}
                      className="w-4 h-4 rounded accent-[#007AFF]"
                    />
                    <span>{isSw ? 'Pakia pia faili la .SQL kwenye Drive' : 'Also upload .SQL copy to Drive'}</span>
                  </label>
                  <button
                    type="submit"
                    disabled={isSavingDriveConfig}
                    className="w-full px-4 py-2 rounded-xl bg-[#007AFF] hover:bg-blue-600 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm transition-all active:scale-95 disabled:opacity-60 cursor-pointer"
                  >
                    {isSavingDriveConfig ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                    <span>{isSw ? 'Hifadhi Ratiba ya Google Drive' : 'Save Google Drive Schedule'}</span>
                  </button>
                </div>
              </div>

              {config.googleDriveLastSyncAt && (
                <div className="text-[11px] text-gray-600 dark:text-gray-300 flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 border-t border-sky-200/60 dark:border-slate-700">
                  <span>
                    <strong>{isSw ? 'Backup ya Mwisho Drive:' : 'Last Drive Backup:'}</strong>{' '}
                    {formatDateTime(config.googleDriveLastSyncAt)}
                  </span>
                  {config.googleDriveLastSyncFile && (
                    <span className="font-mono text-blue-700 dark:text-blue-300">{config.googleDriveLastSyncFile}</span>
                  )}
                </div>
              )}
            </form>

            {/* Google Drive Product Images & Live Files (shown once authenticated with live token) */}
            {!needsAuth && driveToken && (
            <>
            {/* Google Drive Product Images Subfolder Bar */}
            <div className="p-4 rounded-2xl bg-pink-50/70 dark:bg-pink-950/20 border border-pink-200/70 dark:border-pink-900/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-xl bg-pink-100 dark:bg-pink-900/50 text-pink-600 dark:text-pink-300 shrink-0">
                  <ImageIcon className="w-4 h-4" />
                </div>
                <div className="text-xs">
                  <div className="font-extrabold text-gray-900 dark:text-white">
                    {isSw
                      ? `Folda ya Picha za Bidhaa: ${config.googleDriveFolderName || 'NexusPOS Backups'} / Product Images`
                      : `Product Images Folder: ${config.googleDriveFolderName || 'NexusPOS Backups'} / Product Images`}
                  </div>
                  <div className="text-gray-600 dark:text-gray-300 mt-0.5">
                    {isSw
                      ? `Picha ${driveImagesInfo?.count ?? 0} zimehifadhiwa Google Drive kati ya picha ${liveSummary?.totalProductImages ?? liveSummary?.uploadedImagesCount ?? 0} za wateja kwenye mfumo (pia zote zipo ndani ya faili za .JSON na .SQL).`
                      : `${driveImagesInfo?.count ?? 0} image(s) stored on Google Drive out of ${liveSummary?.totalProductImages ?? liveSummary?.uploadedImagesCount ?? 0} customer product images in the system (all images are also embedded inside .JSON & .SQL backups).`}
                  </div>
                </div>
              </div>
              {isSafeExternalHttpsUrl(driveImagesInfo?.folderWebViewLink) && (
                <a
                  href={driveImagesInfo?.folderWebViewLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-pink-200 dark:border-pink-800 text-pink-700 dark:text-pink-300 text-xs font-bold inline-flex items-center gap-1.5 hover:bg-pink-50 dark:hover:bg-pink-950/40 shrink-0 transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>{isSw ? 'Fungua Picha Drive' : 'Open Images Folder'}</span>
                </a>
              )}
            </div>

            {/* Real Google Drive Files List */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-extrabold text-gray-900 dark:text-white flex items-center gap-2">
                  <FolderOpen className="w-4 h-4 text-[#007AFF]" />
                  <span>
                    {isSw
                      ? `Faili za Backup Kwenye Google Drive (${config.googleDriveFolderName})`
                      : `Google Drive Backups (${config.googleDriveFolderName})`}
                  </span>
                </h4>
                <button
                  type="button"
                  onClick={() => driveToken && fetchDriveFiles(driveToken, config.googleDriveFolderName)}
                  disabled={isLoadingDriveFiles}
                  className="text-xs font-bold text-[#007AFF] hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoadingDriveFiles ? 'animate-spin' : ''}`} />
                  <span>{isSw ? 'Sasisha Orodha' : 'Refresh List'}</span>
                </button>
              </div>

              {driveError && (
                <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-200 flex items-center justify-between gap-3">
                  <span>{driveError}</span>
                  <button
                    type="button"
                    onClick={() => driveToken && fetchDriveFiles(driveToken, config.googleDriveFolderName)}
                    className="px-3 py-1 rounded-lg bg-rose-600 text-white font-bold shrink-0 cursor-pointer"
                  >
                    {isSw ? 'Jaribu Tena' : 'Retry'}
                  </button>
                </div>
              )}

              {isLoadingDriveFiles ? (
                <div className="space-y-2.5">
                  {[1, 2, 3].map((i) => (
                    <div
                      key={i}
                      className="h-12 rounded-xl bg-gray-100 dark:bg-slate-800 animate-pulse"
                    />
                  ))}
                </div>
              ) : driveFiles.length === 0 ? (
                <div className="py-10 text-center rounded-2xl border border-dashed border-gray-200 dark:border-slate-700 space-y-2">
                  <Cloud className="w-9 h-9 text-gray-300 dark:text-slate-600 mx-auto" />
                  <p className="text-sm font-bold text-gray-600 dark:text-gray-300">
                    {isSw
                      ? 'Hakuna faili la backup kwenye folda yako ya Google Drive bado.'
                      : 'No backup files in your Google Drive folder yet.'}
                  </p>
                  <p className="text-xs text-gray-400">
                    {isSw
                      ? 'Bonyeza "Pakia Backup Google Drive Sasa" ili kuhifadhi nakala yako ya kwanza kwenye Google Drive.'
                      : 'Click "Back Up to Google Drive Now" to upload your first full-system backup.'}
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-gray-100 dark:border-slate-800 text-[11px] uppercase tracking-wider text-gray-500 dark:text-gray-400">
                        <th className="py-2.5 pr-4 font-bold">{isSw ? 'Faili Kwenye Drive' : 'Drive File'}</th>
                        <th className="py-2.5 px-3 font-bold">{isSw ? 'Ukubwa' : 'Size'}</th>
                        <th className="py-2.5 px-3 font-bold">{isSw ? 'Tarehe' : 'Uploaded'}</th>
                        <th className="py-2.5 pl-3 text-right font-bold">{isSw ? 'Hatua' : 'Actions'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-slate-800 text-xs">
                      {driveFiles.map((df) => (
                        <tr key={df.id} className="hover:bg-gray-50/70 dark:hover:bg-slate-800/40">
                          <td className="py-3 pr-4 font-mono font-semibold text-gray-900 dark:text-white break-all">
                            {df.name}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap font-semibold text-gray-600 dark:text-gray-300">
                            {formatBytes(df.size)}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap text-gray-500 dark:text-gray-400">
                            {formatDateTime(df.createdTime)}
                          </td>
                          <td className="py-3 pl-3 whitespace-nowrap text-right">
                            <div className="inline-flex items-center gap-1.5">
                              {isSafeExternalHttpsUrl(df.webViewLink) && (
                                <a
                                  href={df.webViewLink}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title={isSw ? 'Fungua Kwenye Google Drive' : 'Open in Google Drive'}
                                  className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-gray-700 dark:text-gray-300 transition-colors"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" />
                                </a>
                              )}
                              <button
                                type="button"
                                onClick={() => handleDownloadFromDrive(df)}
                                disabled={driveBusyFileId === df.id}
                                className="px-2.5 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span className="hidden sm:inline">{isSw ? 'Pakua' : 'Download'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRestoreFromDrive(df)}
                                disabled={driveBusyFileId === df.id || isRestoring}
                                className="px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span className="hidden sm:inline">{isSw ? 'Rejesha' : 'Restore'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteFromDrive(df)}
                                disabled={driveBusyFileId === df.id}
                                title={isSw ? 'Futa Kwenye Google Drive' : 'Delete From Google Drive'}
                                className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 cursor-pointer disabled:opacity-50"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            </>
            )}
          </div>
        )}
      </div>

      {/* Download & Upload Full-System Database Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Download Card */}
        <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-gray-200 dark:border-slate-800 shadow-sm flex flex-col justify-between space-y-5">
          <div className="space-y-2">
            <div className="flex items-center gap-2.5">
              <div className="p-2.5 rounded-xl bg-blue-100 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400">
                <Download className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-gray-900 dark:text-white">
                  {isSw ? 'Pakua Database ya Mfumo Mzima (Download)' : 'Download Entire System Database'}
                </h3>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  {isSw
                    ? 'Inapakua biashara zote, akaunti za wamiliki, bidhaa pamoja na picha zote za bidhaa za wateja, mauzo, miamala na mipangilio ya mfumo.'
                    : 'Exports every business tenant, owner account, inventory with all customer product images, sales, transactions, and platform settings.'}
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() =>
                triggerDownload(
                  '/api/vendor/system-backup/export-json',
                  `nexus_pos_FULL_SYSTEM_${new Date().toISOString().slice(0, 10)}.json`,
                  'json'
                )
              }
              disabled={isDownloading !== null}
              className="flex items-center justify-center gap-2 px-4 py-3.5 rounded-2xl bg-[#007AFF] hover:bg-blue-600 text-white text-xs sm:text-sm font-bold shadow-sm shadow-blue-500/20 transition-all active:scale-95 disabled:opacity-60 cursor-pointer"
            >
              {isDownloading === 'json' ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <FileArchive className="w-4 h-4" />
              )}
              <span>{isSw ? 'Pakua Mfumo Mzima (.JSON)' : 'Download Full System (.JSON)'}</span>
            </button>

            <button
              type="button"
              onClick={() =>
                triggerDownload(
                  '/api/vendor/system-backup/export-sql',
                  `nexus_pos_FULL_SYSTEM_${new Date().toISOString().slice(0, 10)}.sql`,
                  'sql'
                )
              }
              disabled={isDownloading !== null}
              className="flex items-center justify-center gap-2 px-4 py-3.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-bold shadow-sm shadow-indigo-500/20 transition-all active:scale-95 disabled:opacity-60 cursor-pointer"
            >
              {isDownloading === 'sql' ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <FileCode className="w-4 h-4" />
              )}
              <span>{isSw ? 'Pakua MySQL Yote (.SQL)' : 'Download Full MySQL (.SQL)'}</span>
            </button>
          </div>
        </div>

        {/* Upload & Restore Card */}
        <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-gray-200 dark:border-slate-800 shadow-sm flex flex-col justify-between space-y-5">
          <div className="space-y-2">
            <div className="flex items-center gap-2.5">
              <div className="p-2.5 rounded-xl bg-emerald-100 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
                <Upload className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-gray-900 dark:text-white">
                  {isSw ? 'Pakia & Rejesha Database ya Mfumo Mzima (Upload)' : 'Upload & Restore Entire System Database'}
                </h3>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  {isSw
                    ? 'Chagua faili la .json au .sql ulilopakua awali — hurejesha database yote pamoja na picha zote za bidhaa za wateja. Nakala ya usalama huhifadhiwa kwanza.'
                    : 'Upload a previously exported .json or .sql backup file — restores the full database and all customer product images automatically after saving a safety snapshot.'}
                </p>
              </div>
            </div>
          </div>

          <input
            ref={jsonUploadInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleUploadJSONFile}
            className="hidden"
          />
          <input
            ref={sqlUploadInputRef}
            type="file"
            accept=".sql,text/plain,application/sql"
            onChange={handleUploadSQLFile}
            className="hidden"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => jsonUploadInputRef.current?.click()}
              disabled={isRestoring}
              className="flex items-center justify-center gap-2 px-4 py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold shadow-sm shadow-emerald-500/20 transition-all active:scale-95 disabled:opacity-60 cursor-pointer"
            >
              {isRestoring ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
              <span>{isSw ? 'Pakia Faili ya .JSON' : 'Upload .JSON Backup'}</span>
            </button>

            <button
              type="button"
              onClick={() => sqlUploadInputRef.current?.click()}
              disabled={isRestoring}
              className="flex items-center justify-center gap-2 px-4 py-3.5 rounded-2xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-gray-900 dark:text-white border border-gray-200 dark:border-slate-700 text-xs sm:text-sm font-bold transition-all active:scale-95 disabled:opacity-60 cursor-pointer"
            >
              {isRestoring ? <RefreshCw className="w-4 h-4 animate-spin" /> : <FileCode className="w-4 h-4" />}
              <span>{isSw ? 'Pakia Faili ya .SQL' : 'Upload .SQL Backup'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Automatic Scheduled Server & Email Backup Settings */}
      <form
        onSubmit={handleSaveConfig}
        className="bg-white dark:bg-slate-900 rounded-3xl p-6 sm:p-7 border border-gray-200 dark:border-slate-800 shadow-sm space-y-6"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-gray-100 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-amber-100 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400">
              <Clock className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-gray-900 dark:text-white">
                {isSw ? 'Automatic Backup ya Seva & Email ya Ziada' : 'Server Auto-Backup & Email Notification'}
              </h3>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {isSw
                  ? 'Hifadhi nakala za ziada kwenye seva (backups/system/) hata bila kivinjari kuwa wazi, na tuma taarifa kwa email.'
                  : 'Keep automatic background backups on server disk even when your browser is closed, plus email alerts.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isSaving}
            onClick={handleToggleServerAutoBackup}
            className={`px-4 py-2.5 rounded-2xl font-bold text-xs sm:text-sm flex items-center gap-2 transition-all cursor-pointer border disabled:opacity-60 ${
              config.enabled
                ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                : 'bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-slate-700'
            }`}
          >
            {isSaving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Power className="w-4 h-4" />}
            <span>
              {config.enabled
                ? isSw
                  ? 'Seva Auto-Backup: IMEWASHWA'
                  : 'Server Auto-Backup: ENABLED'
                : isSw
                  ? 'Seva Auto-Backup: IMEZIMWA'
                  : 'Server Auto-Backup: DISABLED'}
            </span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {/* Vendor Email Input */}
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-gray-700 dark:text-gray-300">
              {isSw ? 'Email ya Taarifa za Backup' : 'Backup Notification Email'}
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                value={config.email}
                onChange={(e) => setConfig((prev) => ({ ...prev, email: e.target.value }))}
                placeholder="vendor@example.com"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-sm text-gray-900 dark:text-white focus:ring-2 focus:ring-[#007AFF] outline-none"
              />
            </div>
            <p className="text-[11px] text-gray-500 dark:text-gray-400">
              {emailChannel.configured
                ? isSw
                  ? `Email server iko tayari (${emailChannel.provider}).`
                  : `Email delivery ready (${emailChannel.provider}).`
                : isSw
                  ? 'Weka SMTP kwenye .env au Mipangilio ya Email ili kutuma nakala kwa email.'
                  : 'Configure SMTP in .env or Email Settings to enable email attachments.'}
            </p>
          </div>

          {/* Interval Selector */}
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-gray-700 dark:text-gray-300">
              {isSw ? 'Muda wa Kurudia (Seva)' : 'Server Auto-Backup Interval'}
            </label>
            <select
              value={config.intervalHours}
              onChange={(e) => setConfig((prev) => ({ ...prev, intervalHours: Number(e.target.value) || 24 }))}
              className="w-full px-3.5 py-2.5 rounded-xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-sm font-semibold text-gray-900 dark:text-white focus:ring-2 focus:ring-[#007AFF] outline-none"
            >
              {INTERVAL_OPTIONS.map((opt) => (
                <option key={opt.hours} value={opt.hours}>
                  {isSw ? opt.labelSw : opt.labelEn}
                </option>
              ))}
            </select>
          </div>

          {/* Retention Count */}
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-gray-700 dark:text-gray-300">
              {isSw ? 'Idadi ya Nakala za Kuhifadhi' : 'Retention Limit'}
            </label>
            <select
              value={config.retentionCount}
              onChange={(e) => setConfig((prev) => ({ ...prev, retentionCount: Number(e.target.value) || 10 }))}
              className="w-full px-3.5 py-2.5 rounded-xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-sm font-semibold text-gray-900 dark:text-white focus:ring-2 focus:ring-[#007AFF] outline-none"
            >
              {RETENTION_OPTIONS.map((count) => (
                <option key={count} value={count}>
                  {isSw ? `Hifadhi nakala ${count} za mwisho` : `Keep last ${count} backups`}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-6 pt-1">
          <label className="flex items-center gap-2.5 text-xs sm:text-sm font-semibold text-gray-700 dark:text-gray-300 cursor-pointer">
            <input
              type="checkbox"
              checked={config.sendEmailOnBackup}
              onChange={(e) => setConfig((prev) => ({ ...prev, sendEmailOnBackup: e.target.checked }))}
              className="w-4 h-4 rounded accent-[#007AFF]"
            />
            <span>{isSw ? 'Tuma taarifa / nakala kwa email' : 'Send email notification / attachment'}</span>
          </label>

          <label className="flex items-center gap-2.5 text-xs sm:text-sm font-semibold text-gray-700 dark:text-gray-300 cursor-pointer">
            <input
              type="checkbox"
              checked={config.includeSqlCopy}
              onChange={(e) => setConfig((prev) => ({ ...prev, includeSqlCopy: e.target.checked }))}
              className="w-4 h-4 rounded accent-[#007AFF]"
            />
            <span>{isSw ? 'Hifadhi pia nakala ya .SQL kwenye seva' : 'Also save .SQL dump on server'}</span>
          </label>
        </div>

        {(config.lastRunMessage || config.lastEmailMessage) && (
          <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-gray-200 dark:border-slate-700 text-xs space-y-1 text-gray-600 dark:text-gray-300">
            {config.lastRunMessage && (
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
                <span>
                  <strong>{isSw ? 'Seva Mwisho:' : 'Last Server Run:'}</strong> {config.lastRunMessage}
                </span>
              </div>
            )}
            {config.lastEmailMessage && (
              <div className="flex items-center gap-2">
                <Mail className="w-4 h-4 text-blue-500 shrink-0" />
                <span>
                  <strong>{isSw ? 'Hali ya Email:' : 'Email Status:'}</strong> {config.lastEmailMessage}
                </span>
              </div>
            )}
          </div>
        )}

        <div className="flex items-center justify-end pt-2 border-t border-gray-100 dark:border-slate-800">
          <button
            type="submit"
            disabled={isSaving}
            className="px-6 py-3 rounded-2xl bg-[#007AFF] hover:bg-blue-600 text-white text-sm font-bold shadow-md shadow-blue-500/20 flex items-center gap-2 transition-all active:scale-95 disabled:opacity-60 cursor-pointer"
          >
            {isSaving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>{isSw ? 'Hifadhi Mipangilio ya Seva' : 'Save Server Backup Settings'}</span>
          </button>
        </div>
      </form>

      {/* Saved Server Backup History Table */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 sm:p-7 border border-gray-200 dark:border-slate-800 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-gray-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <HardDrive className="w-5 h-5 text-[#007AFF]" />
            <div>
              <h3 className="text-base font-extrabold text-gray-900 dark:text-white">
                {isSw ? 'Historia ya Nakala Zilizohifadhiwa Kwenye Seva' : 'Saved Server Backup Snapshots'}
              </h3>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {isSw
                  ? `Jumla ya faili ${files.length} (${formatBytes(totalBackupBytes)}) zilizohifadhiwa kwenye backups/system/.`
                  : `${files.length} backup file(s) (${formatBytes(totalBackupBytes)}) stored safely in backups/system/.`}
              </p>
            </div>
          </div>
        </div>

        {files.length === 0 ? (
          <div className="py-10 text-center space-y-2">
            <Database className="w-10 h-10 text-gray-300 dark:text-slate-600 mx-auto" />
            <p className="text-sm font-bold text-gray-600 dark:text-gray-300">
              {isSw ? 'Bado hakuna nakala ya backup iliyohifadhiwa kwenye seva.' : 'No server backup snapshots saved yet.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-gray-100 dark:border-slate-800 text-[11px] uppercase tracking-wider text-gray-500 dark:text-gray-400">
                  <th className="py-3 pr-4 font-bold">{isSw ? 'Jina la Faili' : 'Filename'}</th>
                  <th className="py-3 px-3 font-bold">{isSw ? 'Aina' : 'Type'}</th>
                  <th className="py-3 px-3 font-bold">{isSw ? 'Ukubwa' : 'Size'}</th>
                  <th className="py-3 px-3 font-bold">{isSw ? 'Tarehe & Muda' : 'Created At'}</th>
                  <th className="py-3 pl-3 text-right font-bold">{isSw ? 'Hatua' : 'Actions'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-slate-800 text-xs sm:text-sm">
                {files.map((file) => (
                  <tr key={file.filename} className="hover:bg-gray-50/70 dark:hover:bg-slate-800/40 transition-colors">
                    <td className="py-3.5 pr-4 font-mono text-xs font-semibold text-gray-900 dark:text-white break-all">
                      {file.filename}
                    </td>
                    <td className="py-3.5 px-3 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase ${
                            file.format === 'sql'
                              ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300'
                              : 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300'
                          }`}
                        >
                          {file.format}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                            file.trigger === 'AUTO'
                              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                              : file.trigger === 'PRE_RESTORE'
                                ? 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
                                : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {file.trigger}
                        </span>
                      </div>
                    </td>
                    <td className="py-3.5 px-3 whitespace-nowrap text-xs font-semibold text-gray-600 dark:text-gray-300">
                      {formatBytes(file.sizeBytes)}
                    </td>
                    <td className="py-3.5 px-3 whitespace-nowrap text-xs text-gray-500 dark:text-gray-400">
                      {formatDateTime(file.createdAt)}
                    </td>
                    <td className="py-3.5 pl-3 whitespace-nowrap text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            triggerDownload(
                              `/api/vendor/system-backup/download/${encodeURIComponent(file.filename)}`,
                              file.filename,
                              file.filename
                            )
                          }
                          disabled={isDownloading !== null}
                          title={isSw ? 'Pakua Faili' : 'Download File'}
                          className="px-2.5 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/50 dark:hover:bg-blue-900/60 text-blue-700 dark:text-blue-300 text-xs font-bold inline-flex items-center gap-1 transition-colors cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">{isSw ? 'Pakua' : 'Download'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleRestoreFromSnapshot(file)}
                          disabled={isRestoring}
                          title={isSw ? 'Rejesha Kutoka Faili Hili' : 'Restore From This Snapshot'}
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 text-xs font-bold inline-flex items-center gap-1 transition-colors cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">{isSw ? 'Rejesha' : 'Restore'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDeleteSnapshot(file)}
                          disabled={deletingFilename === file.filename}
                          title={isSw ? 'Futa Faili' : 'Delete File'}
                          className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 dark:hover:bg-rose-900/60 text-rose-600 dark:text-rose-400 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Custom Explicit Confirmation Modal */}
      {confirmModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-md w-full p-6 border border-gray-200 dark:border-slate-700 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div
                className={`p-2.5 rounded-2xl shrink-0 ${
                  confirmModal.danger
                    ? 'bg-rose-100 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400'
                    : 'bg-blue-100 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400'
                }`}
              >
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-base font-extrabold text-gray-900 dark:text-white">{confirmModal.title}</h4>
                <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-300 mt-1.5 leading-relaxed">
                  {confirmModal.message}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setConfirmModal(null)}
                className="px-4 py-2.5 rounded-xl bg-gray-100 hover:bg-gray-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-gray-700 dark:text-gray-200 text-xs sm:text-sm font-bold cursor-pointer"
              >
                {isSw ? 'Ghairi' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={async () => {
                  const action = confirmModal.onConfirm;
                  setConfirmModal(null);
                  try {
                    await action();
                  } catch (err: any) {
                    setFeedback({ type: 'error', text: err?.message || 'Action failed.' });
                  }
                }}
                className={`px-4 py-2.5 rounded-xl text-white text-xs sm:text-sm font-bold cursor-pointer ${
                  confirmModal.danger ? 'bg-rose-600 hover:bg-rose-700' : 'bg-[#007AFF] hover:bg-blue-600'
                }`}
              >
                {confirmModal.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
