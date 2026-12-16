/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />
import React from 'react';
import ReactDOM from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
import ErrorBoundary from './components/ErrorBoundary';
import { triggerSafeModuleReload } from './utils/lazyWithRetry';
import './index.css';

// Automatically recover if Vite fails to preload a dynamic module chunk (e.g. after a fresh deployment)
if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    triggerSafeModuleReload();
  });

  if ('serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
    registerSW({
      immediate: true,
      onRegisterError() {
        // Silently ignore registration errors on unsupported/restricted origins
      },
    });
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
