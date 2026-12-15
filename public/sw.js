const CACHE_NAME = 'nexus-pos-cache-v4';
const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/icon.svg'
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return Promise.all(
        STATIC_ASSETS.map((asset) => cache.add(asset).catch(() => {}))
      );
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

function isValidAssetResponse(response, pathname) {
  if (!response || !response.ok || response.status !== 200) {
    return false;
  }
  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  // Never cache an HTML fallback page under a JS, CSS, image, or font URL
  if (/\.(js|mjs|cjs|css|svg|png|jpg|jpeg|webp|woff2?|ttf|json)$/i.test(pathname) && contentType.includes('text/html')) {
    return false;
  }
  return true;
}

self.addEventListener('fetch', (event) => {
  // Only intercept GET requests from the same origin
  if (event.request.method !== 'GET') {
    return;
  }

  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) {
    return;
  }

  // Never intercept API calls, SSE streams, Vite dev endpoints, or source TypeScript/JSX files
  if (
    url.pathname.startsWith('/api') ||
    url.pathname.includes('/updates') ||
    url.pathname.startsWith('/@') ||
    url.pathname.startsWith('/node_modules/') ||
    url.pathname.startsWith('/pages/') ||
    url.pathname.startsWith('/components/') ||
    url.pathname.startsWith('/context/') ||
    url.pathname.startsWith('/services/') ||
    url.pathname.startsWith('/utils/') ||
    /\.(tsx?|jsx|map)$/i.test(url.pathname)
  ) {
    return;
  }

  // Hashed production bundles (./assets/* or /assets/*) -> Cache-First with strict MIME validation
  if (url.pathname.includes('/assets/')) {
    event.respondWith(
      caches.match(event.request).then((cached) => {
        if (cached) {
          return cached;
        }
        return fetch(event.request).then((response) => {
          if (isValidAssetResponse(response, url.pathname)) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone)).catch(() => {});
          }
          return response;
        }).catch(() => caches.match(event.request).then((c) => c || Response.error()));
      })
    );
    return;
  }

  // HTML page navigation -> Network-First with reliable offline App Shell fallback
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request, { cache: 'no-cache' })
        .then((response) => {
          if (response && response.ok && response.status === 200) {
            const clone = response.clone();
            const rootClone = response.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put('/index.html', clone).catch(() => {});
              cache.put('/', rootClone).catch(() => {});
            }).catch(() => {});
          }
          return response;
        })
        .catch(() =>
          caches.match('/index.html').then((cached) =>
            cached || caches.match('/').then((rootCached) => rootCached || Response.error())
          )
        )
    );
    return;
  }

  // Static images/icons/manifest/css/js -> Network-First with cache fallback
  if (/\.(png|jpg|jpeg|webp|svg|ico|woff2?|ttf|json|css|js)$/i.test(url.pathname)) {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (isValidAssetResponse(response, url.pathname)) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone)).catch(() => {});
          }
          return response;
        })
        .catch(() => caches.match(event.request).then((cached) => cached || Response.error()))
    );
  }
});
