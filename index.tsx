/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />
import React from 'react';
import ReactDOM from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
import ErrorBoundary from './components/ErrorBoundary';
import { triggerSafeModuleReload } from './utils/lazyWithRetry';
import './index.css';

const reportedErrors = new Set<string>();
const reportClientError = (type: string, message: string, stack?: string) => {
  try {
    const key = `${type}:${message.slice(0, 120)}`;
    if (reportedErrors.has(key) || reportedErrors.size >= 8) return;
    reportedErrors.add(key);
    const payload = JSON.stringify({
      type,
      message: message.slice(0, 500),
      stack: (stack || '').slice(0, 1500),
      url: typeof window !== 'undefined' ? window.location.href : '',
    });
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([payload], { type: 'application/json' });
      navigator.sendBeacon('/api/client-error', blob);
    } else {
      fetch('/api/client-error', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        keepalive: true,
      }).catch(() => {});
    }
  } catch {}
};

// Automatically recover if Vite fails to preload a dynamic module chunk (e.g. after a fresh deployment)
if (typeof window !== 'undefined') {
  window.addEventListener('error', (event) => {
    const msg = event?.error?.message || event?.message || 'Window runtime error';
    const stack = event?.error?.stack || `${event?.filename || ''}:${event?.lineno || 0}:${event?.colno || 0}`;
    reportClientError('window.error', String(msg), String(stack));
  });

  window.addEventListener('unhandledrejection', (event) => {
    const reason: any = event?.reason;
    const msg = reason?.message || (typeof reason === 'string' ? reason : 'Unhandled promise rejection');
    const stack = reason?.stack || '';
    reportClientError('unhandledrejection', String(msg), String(stack));
  });

  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    triggerSafeModuleReload();
  });

  if ('serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
    if (import.meta.env.PROD) {
      registerSW({
        immediate: true,
        onRegisterError() {
          // Silently ignore registration errors on unsupported/restricted origins
        },
      });
    } else {
      // In dev/preview mode, remove any previously registered service workers & stale caches so they never blank the screen
      const hadController = Boolean(navigator.serviceWorker.controller);
      Promise.all([
        navigator.serviceWorker.getRegistrations().then((regs) =>
          Promise.all(regs.map((reg) => reg.unregister().catch(() => false)))
        ).catch(() => []),
        ('caches' in window
          ? caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k).catch(() => false))))
          : Promise.resolve([])
        ).catch(() => []),
      ]).then(() => {
        if (hadController) {
          try {
            if (!sessionStorage.getItem('nexus_dev_sw_cleaned')) {
              sessionStorage.setItem('nexus_dev_sw_cleaned', '1');
              window.location.reload();
            }
          } catch {}
        }
      }).catch(() => {});
    }
  }
}

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);

if (typeof window !== 'undefined') {
  (window as any).__NEXUS_APP_MOUNTED__ = true;
  if ((window as any).__NEXUS_BOOT_TIMER__) {
    clearTimeout((window as any).__NEXUS_BOOT_TIMER__);
    (window as any).__NEXUS_BOOT_TIMER__ = null;
  }
  try {
    sessionStorage.removeItem('nexus_boot_auto_recovered');
  } catch {}
}
