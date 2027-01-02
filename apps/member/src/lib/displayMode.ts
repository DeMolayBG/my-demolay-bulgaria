/**
 * Whether the app runs installed (added to the home screen / installed as an app) rather than in a
 * browser tab: `display-mode: standalone` (Android, desktop, iOS 16.4+) or Safari's own
 * `navigator.standalone` (older iOS home-screen apps).
 */
export function isInstalledApp(): boolean {
  const nav = globalThis.navigator as (Navigator & { standalone?: boolean }) | undefined;
  if (nav?.standalone === true) return true;
  return (
    typeof globalThis.matchMedia === 'function' &&
    globalThis.matchMedia('(display-mode: standalone)').matches
  );
}
