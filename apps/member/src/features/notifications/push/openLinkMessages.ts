/**
 * The page side of a tapped notification (public/push-sw.js › notificationclick): the service worker
 * asks an open window to show the notification's link in place, through the app's router, and waits
 * for an answer on the message port. Without an answer it loads the page instead.
 */

interface OpenLinkMessage {
  type: 'open-link';
  link: string;
}

/** Only app paths (as the worker and the push sender allow): "/…", never "//…" or a full URL. */
export function isOpenLinkMessage(data: unknown): data is OpenLinkMessage {
  if (typeof data !== 'object' || data === null) return false;
  const { type, link } = data as { type?: unknown; link?: unknown };
  return (
    type === 'open-link' &&
    typeof link === 'string' &&
    link.startsWith('/') &&
    !link.startsWith('//')
  );
}

/** Listens for the worker's "open this link" messages; returns the function that stops listening. */
export function listenForOpenLink(
  navigate: (to: string) => void,
  container: ServiceWorkerContainer | undefined = typeof navigator !== 'undefined' &&
  'serviceWorker' in navigator
    ? navigator.serviceWorker
    : undefined,
): () => void {
  if (!container) return () => undefined;
  const onMessage = (event: MessageEvent) => {
    if (!isOpenLinkMessage(event.data)) return;
    navigate(event.data.link);
    event.ports[0]?.postMessage('opened');
  };
  container.addEventListener('message', onMessage);
  container.startMessages();
  return () => container.removeEventListener('message', onMessage);
}
