import React, { ComponentType, lazy, useEffect, useState } from 'react';

const RELOAD_STORAGE_KEY = 'nexus_module_reload_ts';
const RESTORE_PAGE_KEY = 'nexus_restore_page';
const RELOAD_COOLDOWN_MS = 15000;

export function isModuleLoadError(error: unknown): boolean {
  const message =
    error instanceof Error
      ? `${error.name} ${error.message}`
      : typeof error === 'string'
        ? error
        : String(error || '');

  const normalized = message.toLowerCase();
  return (
    normalized.includes('failed to fetch dynamically imported module') ||
    normalized.includes('importing a module script failed') ||
    normalized.includes('error loading dynamically imported module') ||
    normalized.includes('loading chunk') ||
    normalized.includes('chunkloaderror') ||
    normalized.includes('loading css chunk') ||
    normalized.includes('outdated optimize dep') ||
    normalized.includes('unable to preload css') ||
    normalized.includes('failed to load module script') ||
    normalized.includes('mime type')
  );
}

export async function clearAppCaches(): Promise<void> {
  try {
    if (typeof window !== 'undefined' && 'caches' in window) {
      const cacheNames = await caches.keys();
      await Promise.all(cacheNames.map((name) => caches.delete(name)));
    }
  } catch {
    // Ignore cache clear failures
  }
}

export function triggerSafeModuleReload(activePage?: string): boolean {
  if (typeof window === 'undefined') return false;

  try {
    const lastReloadRaw = sessionStorage.getItem(RELOAD_STORAGE_KEY);
    const lastReload = lastReloadRaw ? Number(lastReloadRaw) : 0;
    const now = Date.now();

    if (now - lastReload < RELOAD_COOLDOWN_MS) {
      return false;
    }

    sessionStorage.setItem(RELOAD_STORAGE_KEY, String(now));
    if (activePage) {
      sessionStorage.setItem(RESTORE_PAGE_KEY, activePage);
    }
  } catch {
    // Continue even if sessionStorage is restricted
  }

  clearAppCaches().finally(() => {
    window.location.reload();
  });

  return true;
}

export function consumeRestoredPage(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const page = sessionStorage.getItem(RESTORE_PAGE_KEY);
    if (page) {
      sessionStorage.removeItem(RESTORE_PAGE_KEY);
      return page;
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function lazyWithRetry<T extends ComponentType<any>>(
  importer: () => Promise<{ default: T }>,
  moduleName?: string
) {
  return lazy(async () => {
    const retryDelays = [350, 900, 1800];
    let lastError: unknown;

    for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
      try {
        const mod = await importer();
        if (mod && mod.default) {
          return mod;
        }
        throw new Error(`Module "${moduleName || 'unknown'}" did not export a default component.`);
      } catch (err) {
        lastError = err;

        if (attempt < retryDelays.length) {
          await sleep(retryDelays[attempt]);
          continue;
        }
      }
    }

    if (isModuleLoadError(lastError)) {
      const reloaded = triggerSafeModuleReload(moduleName);
      if (reloaded) {
        // Keep Suspense fallback visible while page reloads cleanly
        return new Promise<{ default: T }>(() => {});
      }
    }

    throw lastError;
  });
}

export function useDebounce<T>(value: T, delayMs = 200): T {
  const [debouncedValue, setDebouncedValue] = useState<T>(value);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedValue(value);
    }, delayMs);

    return () => clearTimeout(timer);
  }, [value, delayMs]);

  return debouncedValue;
}

export const MAX_IMAGE_UPLOAD_MB = 5;
export const MAX_IMAGE_UPLOAD_BYTES = MAX_IMAGE_UPLOAD_MB * 1024 * 1024;

export interface ProcessedImageResult {
  dataUrl: string;
  width: number;
  height: number;
  originalBytes: number;
  outputBytes: number;
  mimeType: string;
}

export function formatBytesReadable(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function processImageFileUpload(
  file: File,
  options?: {
    maxDimension?: number;
    quality?: number;
    preserveTransparency?: boolean;
    language?: string;
  }
): Promise<ProcessedImageResult> {
  const isSw = options?.language === 'sw';
  const maxDimension = options?.maxDimension ?? 800;
  const quality = options?.quality ?? 0.85;
  const preserveTransparency = Boolean(options?.preserveTransparency);

  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error(isSw ? 'Hakuna faili lililochaguliwa.' : 'No file selected.'));
      return;
    }

    if (!file.type || !file.type.toLowerCase().startsWith('image/')) {
      reject(
        new Error(
          isSw
            ? 'Tafadhali chagua faili la picha pekee (JPG, PNG, au WEBP).'
            : 'Please select a valid image file only (JPG, PNG, or WEBP).'
        )
      );
      return;
    }

    if (file.size > MAX_IMAGE_UPLOAD_BYTES) {
      const actualMb = (file.size / (1024 * 1024)).toFixed(2);
      reject(
        new Error(
          isSw
            ? `Picha ni kubwa sana (${actualMb} MB). Kiwango cha juu kinachoruhusiwa ni ${MAX_IMAGE_UPLOAD_MB} MB.`
            : `Image is too large (${actualMb} MB). Maximum allowed size is ${MAX_IMAGE_UPLOAD_MB} MB.`
        )
      );
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => {
      reject(new Error(isSw ? 'Imeshindwa kusoma faili la picha.' : 'Failed to read image file.'));
    };
    reader.onload = (ev) => {
      const rawDataUrl = typeof ev.target?.result === 'string' ? ev.target.result : '';
      if (!rawDataUrl) {
        reject(new Error(isSw ? 'Picha haina maudhui sahihi.' : 'Invalid image data.'));
        return;
      }

      const img = new Image();
      img.onerror = () => {
        reject(new Error(isSw ? 'Picha imeharibika au haifunguki.' : 'Image could not be decoded.'));
      };
      img.onload = () => {
        let width = img.naturalWidth || img.width || maxDimension;
        let height = img.naturalHeight || img.height || maxDimension;

        if (width > height) {
          if (width > maxDimension) {
            height = Math.max(1, Math.round((height * maxDimension) / width));
            width = maxDimension;
          }
        } else if (height > maxDimension) {
          width = Math.max(1, Math.round((width * maxDimension) / height));
          height = maxDimension;
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({
            dataUrl: rawDataUrl,
            width,
            height,
            originalBytes: file.size,
            outputBytes: file.size,
            mimeType: file.type || 'image/jpeg',
          });
          return;
        }

        const keepPng = preserveTransparency && (file.type === 'image/png' || file.type === 'image/webp');
        if (!keepPng) {
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, width, height);
        }
        ctx.drawImage(img, 0, 0, width, height);

        let compressedUrl = keepPng
          ? canvas.toDataURL('image/png')
          : canvas.toDataURL('image/jpeg', quality);

        // If PNG logo is still unusually large (> 1.5MB), fall back to high-quality JPEG
        if (keepPng && compressedUrl.length > 2 * 1024 * 1024) {
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);
          compressedUrl = canvas.toDataURL('image/jpeg', quality);
        }

        const approxBytes = Math.round((compressedUrl.length * 3) / 4);
        resolve({
          dataUrl: compressedUrl,
          width,
          height,
          originalBytes: file.size,
          outputBytes: approxBytes,
          mimeType: compressedUrl.startsWith('data:image/png') ? 'image/png' : 'image/jpeg',
        });
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  });
}
