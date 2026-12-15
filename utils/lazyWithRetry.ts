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

