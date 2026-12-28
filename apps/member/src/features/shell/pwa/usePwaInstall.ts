import { useCallback, useSyncExternalStore } from 'react';

import { useMediaQuery } from '@/lib/hooks';

import {
  clearDeferredPrompt,
  getInstallState,
  markInstalled,
  subscribeInstallState,
} from './installPrompt';

export type PwaPlatform = 'ios' | 'android' | 'desktop';
/**
 * The way to the home screen on iPhone and iPad (no install button exists there): Safari's Share sheet, Chrome's own
 * Share button (Chrome on iOS 16.4 and later), or another browser, which first has to open the page in Safari.
 */
export type IosRoute = 'safari' | 'chrome' | 'other';
export type InstallOutcome = 'accepted' | 'dismissed' | 'unavailable';

export interface PwaInstallState {
  /** Running as an installed app (display-mode standalone, or iOS home-screen web app). */
  isInstalled: boolean;
  /** The browser offered an install prompt (Chromium on Android/desktop) — show an "Install app" button. */
  canPrompt: boolean;
  /** iOS/iPadOS Safari: no prompt API — show "Share → Add to Home Screen" guidance instead. */
  showIosInstructions: boolean;
  platform: PwaPlatform;
  /** iPhone and iPad only (null elsewhere): which steps lead to the home screen in this browser. */
  iosRoute: IosRoute | null;
  /** Opens the native install dialog (only when `canPrompt`). Resolves with the user's choice. */
  promptInstall: () => Promise<InstallOutcome>;
}

function detectPlatform(): PwaPlatform {
  if (typeof navigator === 'undefined') return 'desktop';
  const ua = navigator.userAgent;
  const isIos =
    /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
  if (isIos) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'desktop';
}

function isIosStandalone(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** The iOS route from a user agent: CriOS on iOS 16.4+ is Chrome with Share, FxiOS/EdgiOS/others go through Safari. */
export function detectIosRoute(ua: string): IosRoute {
  if (/CriOS\//.test(ua)) {
    const m = /OS (\d+)[._](\d+)/.exec(ua);
    const major = m ? Number(m[1]) : 0;
    const minor = m ? Number(m[2]) : 0;
    return major > 16 || (major === 16 && minor >= 4) ? 'chrome' : 'other';
  }
  if (/FxiOS\/|EdgiOS\/|OPiOS\/|GSA\/|FBAN|FBAV|Instagram|YaBrowser/.test(ua)) return 'other';
  return 'safari';
}

const PLATFORM = detectPlatform();
const IOS_ROUTE: IosRoute | null =
  PLATFORM === 'ios' && typeof navigator !== 'undefined'
    ? detectIosRoute(navigator.userAgent)
    : null;

/**
 * PWA install helper for the profile/settings page (never prompts on its own):
 *
 *   const pwa = usePwaInstall();
 *   if (pwa.isInstalled) → "Installed" state
 *   else if (pwa.canPrompt) → <Button onClick={() => void pwa.promptInstall()}>Install app</Button>
 *   else if (pwa.showIosInstructions) → Share → "Add to Home Screen" steps
 *   else → "Use your browser menu to install" hint
 */
export function usePwaInstall(): PwaInstallState {
  const install = useSyncExternalStore(subscribeInstallState, getInstallState, getInstallState);
  const standalone = useMediaQuery('(display-mode: standalone)');
  const isInstalled = install.installed || standalone || isIosStandalone();

  const promptInstall = useCallback(async (): Promise<InstallOutcome> => {
    const deferred = getInstallState().deferredPrompt;
    if (!deferred) return 'unavailable';
    await deferred.prompt();
    const choice = await deferred.userChoice;
    clearDeferredPrompt();
    if (choice.outcome === 'accepted') markInstalled();
    return choice.outcome;
  }, []);

  return {
    isInstalled,
    canPrompt: !isInstalled && install.deferredPrompt !== null,
    showIosInstructions: !isInstalled && PLATFORM === 'ios',
    platform: PLATFORM,
    iosRoute: IOS_ROUTE,
    promptInstall,
  };
}
