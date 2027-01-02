import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { useRegisterSW } from 'virtual:pwa-register/react';

import { startUpdateChecks } from './recovery';

const UPDATE_TOAST_ID = 'pwa-update';

/**
 * Registers the service worker (production builds; a no-op stub in dev) and surfaces its lifecycle:
 *  - a persistent "A new version is available — Reload" toast when an update is waiting
 *  - a one-off "Ready to work offline" toast after the first install
 *  - update checks on resume and every hour (an installed app can stay open for days), and the
 *    update toast offered again on resume when it was dismissed and the new version still waits.
 * Mounted once in App.tsx. Renders nothing.
 */
export function PwaUpdatePrompt() {
  const { t } = useTranslation();
  const [registration, setRegistration] = useState<ServiceWorkerRegistration | null>(null);
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    offlineReady: [offlineReady],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, registration) {
      if (registration) setRegistration(registration);
    },
    onRegisterError() {
      // Registration can fail in private windows or unsupported browsers — the app still works online.
    },
  });

  useEffect(() => {
    if (!needRefresh) return;
    toast(t('shell.pwa.updateAvailable'), {
      id: UPDATE_TOAST_ID,
      description: t('shell.pwa.updateDescription'),
      duration: Number.POSITIVE_INFINITY,
      action: {
        label: t('shell.pwa.reload'),
        onClick: () => {
          void Promise.resolve(updateServiceWorker(true));
        },
      },
      onDismiss: () => setNeedRefresh(false),
    });
  }, [needRefresh, setNeedRefresh, t, updateServiceWorker]);

  useEffect(() => {
    if (!registration) return;
    return startUpdateChecks(registration, { onWaiting: () => setNeedRefresh(true) });
  }, [registration, setNeedRefresh]);

  const offlineToastShown = useRef(false);
  useEffect(() => {
    if (!offlineReady || offlineToastShown.current) return;
    offlineToastShown.current = true;
    toast.success(t('shell.pwa.offlineReady'));
  }, [offlineReady, t]);

  return null;
}
