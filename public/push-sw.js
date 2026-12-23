/* PublicSky Web Push Service Worker handlers (imported by Workbox SW) */

self.addEventListener('push', (event) => {
  let data = {
    title: 'PublicSky Weather Alert',
    body: 'Tap to view the latest hyperlocal forecast.',
    tag: 'publicsky-alert',
    url: '/',
    kind: 'rain',
    urgency: 'normal',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        data = { ...data, ...parsed };
      }
    } catch {
      const text = event.data.text();
      if (text) data.body = text;
    }
  }

  const isHighUrgency = data.urgency === 'high' || data.kind === 'severe';

  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: data.tag || 'publicsky-alert',
      renotify: isHighUrgency,
      requireInteraction: isHighUrgency,
      data: {
        url: typeof data.url === 'string' && data.url.startsWith('/') ? data.url : '/',
      },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetPath =
    (event.notification.data && typeof event.notification.data.url === 'string'
      ? event.notification.data.url
      : '/') || '/';
  const targetUrl = new URL(targetPath, self.location.origin).toString();

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((windowClients) => {
        for (const client of windowClients) {
          if (client.url.startsWith(self.location.origin) && 'focus' in client) {
            if ('navigate' in client && client.url !== targetUrl) {
              return client.navigate(targetUrl).then(() => client.focus());
            }
            return client.focus();
          }
        }
        return self.clients.openWindow(targetUrl);
      }),
  );
});
