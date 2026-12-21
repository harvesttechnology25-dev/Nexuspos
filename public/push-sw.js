/* Nexus POS Web Push Handler — imported by the generated Workbox Service Worker */

self.addEventListener('push', (event) => {
  if (!event.data) return;

  let payload = {};
  try {
    payload = event.data.json();
  } catch {
    payload = { title: 'Nexus POS', body: event.data.text() };
  }

  const title = payload.title || 'Mauzo Mapya!';
  const options = {
    body: payload.body || 'Muamala mpya umekamilika.',
    icon: payload.icon || '/pwa-192x192.png',
    badge: payload.badge || '/pwa-192x192.png',
    tag: payload.tag || (payload.sale && payload.sale.id ? 'nexus-sale-' + payload.sale.id : 'nexus-sale'),
    renotify: false,
    vibrate: [150, 80, 150],
    data: {
      url: payload.url || '/',
      sale: payload.sale || null,
    },
  };

  event.waitUntil(
    Promise.all([
      self.registration.showNotification(title, options),
      self.clients
        .matchAll({ type: 'window', includeUncontrolled: true })
        .then((windowClients) => {
          for (const client of windowClients) {
            if (payload.sale) {
              try {
                client.postMessage({ type: 'NEXUS_PUSH_SALE', sale: payload.sale });
              } catch {
                // Ignore client messaging failures
              }
            }
          }
        })
        .catch(() => {}),
    ])
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((windowClients) => {
        for (const client of windowClients) {
          if (client.url && 'focus' in client) {
            return client.focus();
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return undefined;
      })
  );
});
