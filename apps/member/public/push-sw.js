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

/*
 * Asks an open window of the app to show the link in place (the app's router, so an unsent draft or
 * a scroll position is kept). Resolves true when the page answered, false when it did not in time
 * (an older page without the listener, or a page still starting).
 */
function askWindowToOpen(client, link) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (answer) => {
      if (done) return;
      done = true;
      resolve(answer);
    };
    try {
      const channel = new MessageChannel();
      channel.port1.onmessage = () => finish(true);
      client.postMessage({ type: 'open-link', link }, [channel.port2]);
    } catch {
      finish(false);
      return;
    }
    setTimeout(() => finish(false), 1500);
  });
}

/* The window to reuse: a visible one of the app first, then any other of the app. */
function pickWindow(windows) {
  const own = windows.filter((client) => new URL(client.url).origin === self.location.origin);
  return (
    own.find((client) => client.focused) ||
    own.find((client) => client.visibilityState === 'visible') ||
    own[0] ||
    null
  );
}

/*
 * Opens the link of a tapped notification: in an open window of the app when there is one (in
 * place, else by loading the page there), else in a new window (the app was closed). A window the
 * worker does not control refuses navigate(); then a new window opens, so a tap never goes nowhere.
 */
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const link = appPath(event.notification.data && event.notification.data.link);
  const url = new URL(link, self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const client = pickWindow(windows);
      if (client) {
        try {
          await client.focus();
        } catch {
          // Focus can be refused; opening the link still matters more.
        }
        if (await askWindowToOpen(client, link)) return;
        try {
          if ('navigate' in client && (await client.navigate(url))) return;
        } catch {
          // Not controlled by this worker: fall through to a new window.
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
