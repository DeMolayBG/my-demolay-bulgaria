import type { IosRoute, PwaPlatform } from '@/features/shell/pwa/usePwaInstall';

/** The step lists of the install guide: their key in `intro.install.steps`. */
export type StepList = 'iosSafari' | 'iosChrome' | 'android' | 'desktop';

/** The list of steps for a platform (and, on iPhone and iPad, the browser). */
export function stepListOf(platform: PwaPlatform, iosRoute: IosRoute | null): StepList {
  if (platform === 'ios') return iosRoute === 'chrome' ? 'iosChrome' : 'iosSafari';
  return platform;
}
