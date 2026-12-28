/*
 * Phone and desktop notifications (M2j.5), imported by the generated service worker. A message
 * carries only { title, link }: the title in the reader's language and an app path. The full text
 * is read in the app after sign-in.
 */

function appPath(link) {
  return typeof link === 'string' && link.startsWith('/') && !link.startsWith('//') ? link : '/';
}

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = typeof data.title === 'string' && data.title ? data.title : 'My DeMolay';
  event.waitUntil(
    self.registration.showNotification(title, {
      data: { link: appPath(data.link) },
      icon: '/pwa-192x192.png',
      badge: '/pwa-64x64.png',
    }),
  );
});

// Opens the link: focuses a tab of the app when one is open, else opens a new one.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(
    appPath(event.notification.data && event.notification.data.link),
    self.location.origin,
  ).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of windows) {
        if (new URL(client.url).origin === self.location.origin) {
          await client.focus();
          if ('navigate' in client) await client.navigate(url);
          return;
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});

// The push service replaced the subscription: subscribe again with the same key and tell the open
// tabs, which register the new endpoint (the worker has no session of its own).
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    (async () => {
      const options = event.oldSubscription && event.oldSubscription.options;
      if (!options) return;
      const subscription = await self.registration.pushManager.subscribe(options);
      const windows = await self.clients.matchAll({ type: 'window' });
      for (const client of windows) {
        client.postMessage({
          type: 'push-subscription-changed',
          subscription: subscription.toJSON(),
        });
      }
    })(),
  );
});
