import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  signInWithPopup,
  GoogleAuthProvider,
  onAuthStateChanged,
  User as FirebaseUser,
} from 'firebase/auth';
import firebaseConfig from '../firebase-applet-config.json';

export const SCOPES = ['https://www.googleapis.com/auth/drive.file'];

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);

// In-memory access token cache ONLY (never persisted to localStorage/sessionStorage)
let cachedAccessToken: string | null = null;
let cachedFirebaseUser: FirebaseUser | null = null;
let isSigningIn = false;

type AuthListener = (user: FirebaseUser | null, token: string | null) => void;
const listeners = new Set<AuthListener>();

function notifyListeners() {
  for (const fn of listeners) {
    try {
      fn(cachedFirebaseUser, cachedAccessToken);
    } catch {
      // Ignore subscriber errors
    }
  }
}

export class DriveAuthExpiredError extends Error {
  status: number;
  constructor(message = 'Google Drive session expired. Please sign in with Google again.') {
    super(message);
    this.name = 'DriveAuthExpiredError';
    this.status = 401;
  }
}

export interface DriveBackupFile {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  createdTime: string;
  modifiedTime: string;
  webViewLink?: string;
}

export const initGoogleDriveAuth = (
  onAuthSuccess?: (user: FirebaseUser, token: string) => void,
  onAuthFailure?: () => void
) => {
  const internalListener: AuthListener = (user, token) => {
    if (user && token) {
      onAuthSuccess?.(user, token);
    } else {
      onAuthFailure?.();
    }
  };
  listeners.add(internalListener);

  const unsubscribeFirebase = onAuthStateChanged(auth, (user: FirebaseUser | null) => {
    if (user) {
      cachedFirebaseUser = user;
      if (cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthFailure?.();
      }
    } else {
      cachedFirebaseUser = null;
      cachedAccessToken = null;
      onAuthFailure?.();
    }
  });

  return () => {
    listeners.delete(internalListener);
    unsubscribeFirebase();
  };
};

export const googleDriveSignIn = async (
  loginHintEmail?: string
): Promise<{ user: FirebaseUser; accessToken: string }> => {
  const provider = new GoogleAuthProvider();
  for (const scope of SCOPES) {
    provider.addScope(scope);
  }
  const customParams: Record<string, string> = {
    prompt: 'select_account',
  };
  if (loginHintEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(loginHintEmail.trim())) {
    customParams.login_hint = loginHintEmail.trim();
  }
  provider.setCustomParameters(customParams);

  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Failed to get Google Drive access token from sign-in.');
    }
    cachedFirebaseUser = result.user;
    cachedAccessToken = credential.accessToken;
    notifyListeners();
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
};

export const getGoogleDriveAccessToken = (): string | null => cachedAccessToken;
export const getGoogleDriveUser = (): FirebaseUser | null => cachedFirebaseUser;

export const clearGoogleDriveToken = () => {
  cachedAccessToken = null;
  notifyListeners();
};

export const googleDriveSignOut = async (): Promise<void> => {
  cachedAccessToken = null;
  cachedFirebaseUser = null;
  try {
    await auth.signOut();
  } finally {
    notifyListeners();
  }
};

function sanitizeFolderName(name?: string): string {
  const cleaned = String(name || 'NexusPOS Backups')
    .replace(/['"\\]/g, '')
    .trim()
    .slice(0, 80);
  return cleaned || 'NexusPOS Backups';
}

async function driveFetch(url: string, accessToken: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(url, {
    ...init,
    headers: {
      ...(init?.headers || {}),
      Authorization: `Bearer ${accessToken}`,
    },
  });
  if (res.status === 401) {
    clearGoogleDriveToken();
    throw new DriveAuthExpiredError();
  }
  return res;
}

export async function ensureDriveBackupFolder(
  accessToken: string,
  folderName = 'NexusPOS Backups'
): Promise<{ id: string; name: string }> {
  const safeName = sanitizeFolderName(folderName);
  const query = `mimeType='application/vnd.google-apps.folder' and name='${safeName}' and trashed=false`;
  const searchUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
    query
  )}&fields=files(id,name)&spaces=drive&pageSize=1`;

  const searchRes = await driveFetch(searchUrl, accessToken);
  if (!searchRes.ok) {
    const errText = await searchRes.text().catch(() => '');
    throw new Error(`Google Drive folder lookup failed (${searchRes.status}): ${errText || searchRes.statusText}`);
  }
  const searchData = await searchRes.json();
  if (Array.isArray(searchData.files) && searchData.files.length > 0) {
    return { id: searchData.files[0].id, name: searchData.files[0].name };
  }

  const createRes = await driveFetch(
    'https://www.googleapis.com/drive/v3/files?fields=id,name',
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: safeName,
        mimeType: 'application/vnd.google-apps.folder',
      }),
    }
  );
  if (!createRes.ok) {
    const errText = await createRes.text().catch(() => '');
    throw new Error(`Failed to create Google Drive folder (${createRes.status}): ${errText || createRes.statusText}`);
  }
  const created = await createRes.json();
  return { id: created.id, name: created.name };
}

export async function listDriveBackupFiles(
  accessToken: string,
  folderName = 'NexusPOS Backups'
): Promise<{ folderId: string; folderName: string; files: DriveBackupFile[] }> {
  const folder = await ensureDriveBackupFolder(accessToken, folderName);
  const query = `'${folder.id}' in parents and trashed=false and mimeType!='application/vnd.google-apps.folder'`;
  const listUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
    query
  )}&orderBy=createdTime desc&pageSize=50&fields=files(id,name,mimeType,size,createdTime,modifiedTime,webViewLink)`;

  const res = await driveFetch(listUrl, accessToken);
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Failed to list Google Drive backups (${res.status}): ${errText || res.statusText}`);
  }
  const data = await res.json();
  const files: DriveBackupFile[] = (Array.isArray(data.files) ? data.files : []).map((f: any) => ({
    id: String(f.id || ''),
    name: String(f.name || ''),
    mimeType: String(f.mimeType || 'application/octet-stream'),
    size: Number(f.size || 0),
    createdTime: String(f.createdTime || ''),
    modifiedTime: String(f.modifiedTime || f.createdTime || ''),
    webViewLink: typeof f.webViewLink === 'string' ? f.webViewLink : undefined,
  }));

  return { folderId: folder.id, folderName: folder.name, files };
}

export async function uploadBackupToDrive(
  accessToken: string,
  params: {
    filename: string;
    content: string;
    mimeType: string;
    folderName?: string;
    description?: string;
  }
): Promise<DriveBackupFile> {
  const folder = await ensureDriveBackupFolder(accessToken, params.folderName);
  const boundary = `nexus_pos_drive_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

  const metadata = {
    name: params.filename,
    parents: [folder.id],
    mimeType: params.mimeType,
    description: params.description || 'Nexus POS Full-System Database Backup',
  };

  const multipartBody = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(metadata),
    `--${boundary}`,
    `Content-Type: ${params.mimeType}; charset=UTF-8`,
    '',
    params.content,
    `--${boundary}--`,
  ].join('\r\n');

  const uploadUrl =
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size,createdTime,modifiedTime,webViewLink';

  const res = await driveFetch(uploadUrl, accessToken, {
    method: 'POST',
    headers: {
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body: multipartBody,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Google Drive upload failed (${res.status}): ${errText || res.statusText}`);
  }

  const uploaded = await res.json();
  return {
    id: String(uploaded.id || ''),
    name: String(uploaded.name || params.filename),
    mimeType: String(uploaded.mimeType || params.mimeType),
    size: Number(uploaded.size || params.content.length),
    createdTime: String(uploaded.createdTime || new Date().toISOString()),
    modifiedTime: String(uploaded.modifiedTime || new Date().toISOString()),
    webViewLink: typeof uploaded.webViewLink === 'string' ? uploaded.webViewLink : undefined,
  };
}

export async function downloadDriveBackupContent(
  accessToken: string,
  fileId: string
): Promise<string> {
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`;
  const res = await driveFetch(url, accessToken);
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Failed to download file from Google Drive (${res.status}): ${errText || res.statusText}`);
  }
  return await res.text();
}

export async function deleteDriveBackupFile(
  accessToken: string,
  fileId: string
): Promise<void> {
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`;
  const res = await driveFetch(url, accessToken, { method: 'DELETE' });
  if (!res.ok && res.status !== 204) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Failed to delete file from Google Drive (${res.status}): ${errText || res.statusText}`);
  }
}

export interface DriveProductImageSyncResult {
  totalImages: number;
  uploadedCount: number;
  skippedCount: number;
  failedCount: number;
  folderId: string;
  folderName: string;
  folderWebViewLink?: string;
}

const ALLOWED_DRIVE_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

export async function ensureDriveSubfolder(
  accessToken: string,
  parentFolderId: string,
  subfolderName = 'Product Images'
): Promise<{ id: string; name: string; webViewLink?: string }> {
  const safeName = sanitizeFolderName(subfolderName);
  const query = `mimeType='application/vnd.google-apps.folder' and name='${safeName}' and '${parentFolderId}' in parents and trashed=false`;
  const searchUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
    query
  )}&fields=files(id,name,webViewLink)&spaces=drive&pageSize=1`;

  const searchRes = await driveFetch(searchUrl, accessToken);
  if (!searchRes.ok) {
    const errText = await searchRes.text().catch(() => '');
    throw new Error(`Google Drive subfolder lookup failed (${searchRes.status}): ${errText || searchRes.statusText}`);
  }
  const searchData = await searchRes.json();
  if (Array.isArray(searchData.files) && searchData.files.length > 0) {
    const f = searchData.files[0];
    return {
      id: String(f.id),
      name: String(f.name),
      webViewLink: typeof f.webViewLink === 'string' ? f.webViewLink : undefined,
    };
  }

  const createRes = await driveFetch(
    'https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink',
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: safeName,
        mimeType: 'application/vnd.google-apps.folder',
        parents: [parentFolderId],
      }),
    }
  );
  if (!createRes.ok) {
    const errText = await createRes.text().catch(() => '');
    throw new Error(`Failed to create Google Drive subfolder (${createRes.status}): ${errText || createRes.statusText}`);
  }
  const created = await createRes.json();
  return {
    id: String(created.id),
    name: String(created.name),
    webViewLink: typeof created.webViewLink === 'string' ? created.webViewLink : undefined,
  };
}

async function listAllFileNamesInFolder(
  accessToken: string,
  folderId: string
): Promise<Set<string>> {
  const names = new Set<string>();
  let pageToken: string | undefined;
  let guard = 0;

  while (guard < 20) {
    guard += 1;
    const query = `'${folderId}' in parents and trashed=false and mimeType!='application/vnd.google-apps.folder'`;
    const url = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
      query
    )}&fields=nextPageToken,files(name)&pageSize=1000${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;

    const res = await driveFetch(url, accessToken);
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Failed to list folder files (${res.status}): ${errText || res.statusText}`);
    }
    const data = await res.json();
    if (Array.isArray(data.files)) {
      for (const f of data.files) {
        if (typeof f?.name === 'string' && f.name) {
          names.add(f.name);
        }
      }
    }
    if (typeof data.nextPageToken === 'string' && data.nextPageToken) {
      pageToken = data.nextPageToken;
    } else {
      break;
    }
  }

  return names;
}

export async function listDriveProductImagesInfo(
  accessToken: string,
  parentFolderName = 'NexusPOS Backups',
  imagesFolderName = 'Product Images'
): Promise<{ count: number; folderId: string | null; folderName: string; folderWebViewLink?: string }> {
  const parentFolder = await ensureDriveBackupFolder(accessToken, parentFolderName);
  const safeSub = sanitizeFolderName(imagesFolderName);
  const query = `mimeType='application/vnd.google-apps.folder' and name='${safeSub}' and '${parentFolder.id}' in parents and trashed=false`;
  const searchUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
    query
  )}&fields=files(id,name,webViewLink)&spaces=drive&pageSize=1`;

  const searchRes = await driveFetch(searchUrl, accessToken);
  if (!searchRes.ok) {
    return { count: 0, folderId: null, folderName: safeSub };
  }
  const searchData = await searchRes.json();
  if (!Array.isArray(searchData.files) || searchData.files.length === 0) {
    return { count: 0, folderId: null, folderName: safeSub };
  }
  const sub = searchData.files[0];
  const existingNames = await listAllFileNamesInFolder(accessToken, String(sub.id));
  return {
    count: existingNames.size,
    folderId: String(sub.id),
    folderName: String(sub.name || safeSub),
    folderWebViewLink: typeof sub.webViewLink === 'string' ? sub.webViewLink : undefined,
  };
}

export async function uploadBase64FileToDrive(
  accessToken: string,
  params: {
    filename: string;
    base64Data: string;
    mimeType: string;
    parentFolderId: string;
    description?: string;
  }
): Promise<DriveBackupFile> {
  const normalizedMime = params.mimeType.toLowerCase() === 'image/jpg' ? 'image/jpeg' : params.mimeType.toLowerCase();
  if (!ALLOWED_DRIVE_IMAGE_MIMES.has(normalizedMime)) {
    throw new Error(`Unsupported image MIME type: ${params.mimeType}`);
  }

  const boundary = `nexus_pos_img_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const metadata = {
    name: params.filename,
    parents: [params.parentFolderId],
    mimeType: normalizedMime,
    description: params.description || 'Nexus POS Customer Product Image Backup',
  };

  const multipartBody = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(metadata),
    `--${boundary}`,
    `Content-Type: ${normalizedMime}`,
    'Content-Transfer-Encoding: base64',
    '',
    params.base64Data,
    `--${boundary}--`,
  ].join('\r\n');

  const uploadUrl =
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size,createdTime,modifiedTime,webViewLink';

  const res = await driveFetch(uploadUrl, accessToken, {
    method: 'POST',
    headers: {
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body: multipartBody,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Google Drive image upload failed (${res.status}): ${errText || res.statusText}`);
  }

  const uploaded = await res.json();
  return {
    id: String(uploaded.id || ''),
    name: String(uploaded.name || params.filename),
    mimeType: String(uploaded.mimeType || normalizedMime),
    size: Number(uploaded.size || 0),
    createdTime: String(uploaded.createdTime || new Date().toISOString()),
    modifiedTime: String(uploaded.modifiedTime || new Date().toISOString()),
    webViewLink: typeof uploaded.webViewLink === 'string' ? uploaded.webViewLink : undefined,
  };
}

export async function syncProductImagesToDrive(params: {
  accessToken: string;
  authFetchFn: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  parentFolderName?: string;
  imagesFolderName?: string;
  onProgress?: (done: number, total: number, currentFileName?: string) => void;
}): Promise<DriveProductImageSyncResult> {
  const {
    accessToken,
    authFetchFn,
    parentFolderName = 'NexusPOS Backups',
    imagesFolderName = 'Product Images',
    onProgress,
  } = params;

  const imgRes = await authFetchFn('/api/vendor/system-backup/images', { cache: 'no-store' });
  if (!imgRes.ok) {
    const err = await imgRes.json().catch(() => ({}));
    throw new Error(err.error || 'Imeshindwa kupata picha za bidhaa kutoka kwenye seva.');
  }
  const imgData = await imgRes.json();
  const images: Array<{
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    base64Data: string;
  }> = Array.isArray(imgData?.images) ? imgData.images : [];

  const parentFolder = await ensureDriveBackupFolder(accessToken, parentFolderName);
  const imagesFolder = await ensureDriveSubfolder(accessToken, parentFolder.id, imagesFolderName);

  if (images.length === 0) {
    return {
      totalImages: 0,
      uploadedCount: 0,
      skippedCount: 0,
      failedCount: 0,
      folderId: imagesFolder.id,
      folderName: imagesFolder.name,
      folderWebViewLink: imagesFolder.webViewLink,
    };
  }

  const existingNames = await listAllFileNamesInFolder(accessToken, imagesFolder.id);

  let uploadedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;

  for (let i = 0; i < images.length; i++) {
    const img = images[i];
    onProgress?.(i, images.length, img.fileName);

    if (!img?.fileName || !img?.base64Data) {
      failedCount += 1;
      continue;
    }

    if (existingNames.has(img.fileName)) {
      skippedCount += 1;
      continue;
    }

    try {
      await uploadBase64FileToDrive(accessToken, {
        filename: img.fileName,
        base64Data: img.base64Data,
        mimeType: img.mimeType,
        parentFolderId: imagesFolder.id,
      });
      existingNames.add(img.fileName);
      uploadedCount += 1;
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        throw err;
      }
      failedCount += 1;
    }
  }

  onProgress?.(images.length, images.length);

  return {
    totalImages: images.length,
    uploadedCount,
    skippedCount,
    failedCount,
    folderId: imagesFolder.id,
    folderName: imagesFolder.name,
    folderWebViewLink: imagesFolder.webViewLink,
  };
}

export async function executeFullSystemDriveUpload(params: {
  accessToken: string;
  authFetchFn: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  trigger: 'MANUAL' | 'AUTO';
  folderName?: string;
  includeSql?: boolean;
  syncImages?: boolean;
  connectedEmail?: string | null;
  onImageProgress?: (done: number, total: number, currentFileName?: string) => void;
}): Promise<{
  jsonFile: DriveBackupFile;
  sqlFile: DriveBackupFile | null;
  imageSync: DriveProductImageSyncResult | null;
}> {
  const {
    accessToken,
    authFetchFn,
    trigger,
    folderName = 'NexusPOS Backups',
    includeSql = false,
    syncImages = true,
    connectedEmail,
    onImageProgress,
  } = params;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const tag = trigger.toLowerCase();

  const jsonRes = await authFetchFn('/api/vendor/system-backup/export-json');
  if (!jsonRes.ok) {
    const err = await jsonRes.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to fetch full-system JSON backup from server.');
  }
  const jsonContent = await jsonRes.text();
  const jsonFilename = `nexus_pos_FULL_SYSTEM_${tag}_${stamp}.json`;

  const jsonFile = await uploadBackupToDrive(accessToken, {
    filename: jsonFilename,
    content: jsonContent,
    mimeType: 'application/json',
    folderName,
    description: `Nexus POS Full-System Database & Product Images Backup (${trigger})`,
  });

  let sqlFile: DriveBackupFile | null = null;
  if (includeSql) {
    const sqlRes = await authFetchFn('/api/vendor/system-backup/export-sql');
    if (sqlRes.ok) {
      const sqlContent = await sqlRes.text();
      const sqlFilename = `nexus_pos_FULL_SYSTEM_${tag}_${stamp}.sql`;
      sqlFile = await uploadBackupToDrive(accessToken, {
        filename: sqlFilename,
        content: sqlContent,
        mimeType: 'application/sql',
        folderName,
        description: `Nexus POS Full-System MySQL Dump (${trigger})`,
      });
    }
  }

  let imageSync: DriveProductImageSyncResult | null = null;
  if (syncImages) {
    try {
      imageSync = await syncProductImagesToDrive({
        accessToken,
        authFetchFn,
        parentFolderName: folderName,
        imagesFolderName: 'Product Images',
        onProgress: onImageProgress,
      });
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        throw err;
      }
      console.warn('[GoogleDriveBackup] Product image subfolder sync skipped:', err);
    }
  }

  const imageSummaryNote = imageSync
    ? ` + picha ${imageSync.uploadedCount} mpya (${imageSync.totalImages} jumla kwenye Product Images)`
    : '';

  // Persist non-secret sync timestamp/status on server
  await authFetchFn('/api/vendor/system-backup/drive-status', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      status: 'SUCCESS',
      filename: jsonFile.name,
      email: connectedEmail || undefined,
      message: sqlFile
        ? `Backup (${jsonFile.name} & ${sqlFile.name})${imageSummaryNote} imepakiwa Google Drive (${folderName}).`
        : `Backup (${jsonFile.name})${imageSummaryNote} imepakiwa Google Drive (${folderName}).`,
    }),
  }).catch(() => {});

  return { jsonFile, sqlFile, imageSync };
}
