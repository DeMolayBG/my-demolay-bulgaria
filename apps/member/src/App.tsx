import { useEffect } from 'react';
import { RouterProvider } from 'react-router';

import { PushResubscribe } from '@/features/notifications/push/PushResubscribe';
import { listenForOpenLink } from '@/features/notifications/push/openLinkMessages';
import { PwaUpdatePrompt } from '@/features/shell/pwa/PwaUpdatePrompt';
import { startInstallPromptCapture } from '@/features/shell/pwa/installPrompt';

import { createAppRouter } from './app/router';

// Capture `beforeinstallprompt` before any settings page mounts (usePwaInstall reads it later).
startInstallPromptCapture();

const router = createAppRouter();

/**
 * Application root (rendered inside <AppProviders> by main.tsx): the data router built from the
 * route table in src/app/routes.ts, plus service-worker registration / update prompts and the links
 * of tapped notifications.
 */
export default function App() {
  // A tapped notification opens its link in this window, in place (public/push-sw.js).
  useEffect(() => listenForOpenLink((to) => void router.navigate(to)), []);
  return (
    <>
      <RouterProvider router={router} />
      <PwaUpdatePrompt />
      <PushResubscribe />
    </>
  );
}
