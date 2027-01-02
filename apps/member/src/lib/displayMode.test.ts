import { afterEach, describe, expect, it, vi } from 'vitest';

import { isInstalledApp } from './displayMode';

function stubMatchMedia(standalone: boolean) {
  vi.stubGlobal(
    'matchMedia',
    (query: string) =>
      ({
        matches: standalone && query === '(display-mode: standalone)',
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }) as unknown as MediaQueryList,
  );
}

describe('isInstalledApp', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    delete (navigator as Navigator & { standalone?: boolean }).standalone;
  });

  it('is false in a browser tab', () => {
    stubMatchMedia(false);
    expect(isInstalledApp()).toBe(false);
  });

  it('is true in display-mode standalone', () => {
    stubMatchMedia(true);
    expect(isInstalledApp()).toBe(true);
  });

  it('is true for an iOS home-screen app (navigator.standalone)', () => {
    stubMatchMedia(false);
    Object.defineProperty(navigator, 'standalone', { value: true, configurable: true });
    expect(isInstalledApp()).toBe(true);
  });
});
