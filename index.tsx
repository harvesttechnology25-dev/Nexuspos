/// <reference types="vite/client" />
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import ErrorBoundary from './components/ErrorBoundary';
import { clearAppCaches, triggerSafeModuleReload } from './utils/lazyWithRetry';
import './index.css';

// Automatically recover if Vite fails to preload a dynamic module chunk (e.g. after a fresh deployment)
if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    triggerSafeModuleReload();
  });

  // Only register the Service Worker in production builds; in development, unregister any stale SW
  // so Vite's dynamic ES modules and HMR chunks are never served from a stale cache.
  if ('serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
    if (import.meta.env.PROD) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('/sw.js').catch(() => {});
      });
    } else {
      navigator.serviceWorker.getRegistrations().then((registrations) => {
        registrations.forEach((registration) => {
          registration.unregister().catch(() => {});
        });
      }).catch(() => {});
      clearAppCaches();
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
