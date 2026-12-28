import { useEffect } from 'react';

import { useAuth } from '@/auth';
import { usePushSubscribe } from '@/data/hooks';

interface ChangedMessage {
  type: 'push-subscription-changed';
  subscription: { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
}

function isChanged(data: unknown): data is ChangedMessage {
  return (
    typeof data === 'object' &&
    data !== null &&
    (data as { type?: unknown }).type === 'push-subscription-changed'
  );
}

/**
 * Registers the new endpoint when the service worker reports that the push service replaced this
 * device's subscription (M2j.5, `pushsubscriptionchange` in public/push-sw.js). Renders nothing.
 */
export function PushResubscribe() {
  const { user } = useAuth();
  const subscribe = usePushSubscribe();
  const { mutate } = subscribe;

  useEffect(() => {
    if (!user || !('serviceWorker' in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      if (!isChanged(event.data)) return;
      const { endpoint, keys } = event.data.subscription;
      if (!endpoint || !keys?.p256dh || !keys.auth) return;
      mutate({
        endpoint,
        p256dh: keys.p256dh,
        auth: keys.auth,
        userAgent: navigator.userAgent.slice(0, 200),
      });
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [user, mutate]);

  return null;
}
