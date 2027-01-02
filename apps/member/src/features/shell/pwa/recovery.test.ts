import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  AUTO_RECOVERY_KEY,
  AUTO_RECOVERY_WINDOW_MS,
  claimAutoRecovery,
  isChunkLoadError,
  reloadToLatest,
  startUpdateChecks,
} from './recovery';

beforeEach(() => sessionStorage.clear());
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('isChunkLoadError', () => {
  it.each([
    'Failed to fetch dynamically imported module: https://x/assets/Page-abc.js', // Chrome
    'Importing a module script failed.', // Safari (iPhone)
    'error loading dynamically imported module: https://x/assets/Page-abc.js', // Firefox
    'Unable to preload CSS for /assets/Page-abc.css', // Vite preload helper
  ])('knows %s', (message) => {
    expect(isChunkLoadError(new Error(message))).toBe(true);
  });

  it('leaves other errors alone', () => {
    expect(isChunkLoadError(new Error('Cannot read properties of undefined'))).toBe(false);
    expect(isChunkLoadError('Importing a module script failed.')).toBe(false);
  });
});

describe('claimAutoRecovery (no reload loops)', () => {
  it('allows one automatic reload, then none within the window', () => {
    expect(claimAutoRecovery(1_000_000)).toBe(true);
    expect(claimAutoRecovery(1_000_000 + 1000)).toBe(false);
    expect(claimAutoRecovery(1_000_000 + AUTO_RECOVERY_WINDOW_MS - 1)).toBe(false);
    expect(claimAutoRecovery(1_000_000 + AUTO_RECOVERY_WINDOW_MS)).toBe(true);
  });

  it('never reloads on its own when session storage is unavailable', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(claimAutoRecovery()).toBe(false);
  });

  it('remembers the time under its key', () => {
    claimAutoRecovery(42);
    expect(sessionStorage.getItem(AUTO_RECOVERY_KEY)).toBe('42');
  });
});

/** A fake service worker container with one registration. */
function fakeContainer(registration: Partial<ServiceWorkerRegistration> | undefined) {
  const target = new EventTarget();
  const container = Object.assign(target, {
    getRegistration: vi.fn(() => Promise.resolve(registration)),
  }) as unknown as ServiceWorkerContainer;
  return { container, target };
}

describe('reloadToLatest', () => {
  it('activates a waiting version, waits for it to take over, then reloads', async () => {
    const order: string[] = [];
    const postMessage = vi.fn<(message: unknown) => void>();
    const waiting = { postMessage };
    const update = vi.fn(() => Promise.resolve());
    const registration = {
      update,
      installing: null,
      waiting,
    } as unknown as ServiceWorkerRegistration;
    const { container, target } = fakeContainer(registration);
    postMessage.mockImplementation(() => {
      order.push('skip');
      queueMicrotask(() => target.dispatchEvent(new Event('controllerchange')));
    });
    const reload = vi.fn(() => {
      order.push('reload');
    });
    await reloadToLatest({ container, reload, stepTimeoutMs: 5000 });
    expect(update).toHaveBeenCalledTimes(1);
    expect(postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    expect(order).toEqual(['skip', 'reload']);
  });

  it('reloads without a service worker', async () => {
    const { container } = fakeContainer(undefined);
    const reload = vi.fn();
    await reloadToLatest({ container, reload });
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('still reloads when the update check fails or hangs', async () => {
    const registration = {
      update: vi.fn(() => new Promise<void>(() => undefined)),
      installing: null,
      waiting: null,
    } as unknown as ServiceWorkerRegistration;
    const { container } = fakeContainer(registration);
    const reload = vi.fn();
    await reloadToLatest({ container, reload, stepTimeoutMs: 10 });
    expect(reload).toHaveBeenCalledTimes(1);

    const failing = fakeContainer(undefined);
    failing.container.getRegistration = vi.fn(() => Promise.reject(new Error('denied')));
    await reloadToLatest({ container: failing.container, reload, stepTimeoutMs: 10 });
    expect(reload).toHaveBeenCalledTimes(2);
  });
});

describe('startUpdateChecks', () => {
  function setVisibility(state: DocumentVisibilityState) {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
    document.dispatchEvent(new Event('visibilitychange'));
  }

  it('checks on resume and every interval, not twice in a row, never offline', () => {
    vi.useFakeTimers();
    let clock = 0;
    const update = vi.fn(() => Promise.resolve());
    const registration = {
      update,
      waiting: null,
      installing: null,
    } as unknown as ServiceWorkerRegistration;
    const stop = startUpdateChecks(registration, {
      intervalMs: 60_000,
      minGapMs: 10_000,
      now: () => clock,
    });

    setVisibility('visible');
    expect(update).not.toHaveBeenCalled(); // just registered: too soon

    clock = 20_000;
    setVisibility('visible');
    expect(update).toHaveBeenCalledTimes(1);
    setVisibility('visible');
    expect(update).toHaveBeenCalledTimes(1);

    clock = 80_000;
    vi.advanceTimersByTime(60_000);
    expect(update).toHaveBeenCalledTimes(2);

    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    clock = 200_000;
    setVisibility('visible');
    expect(update).toHaveBeenCalledTimes(2);

    stop();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    clock = 400_000;
    setVisibility('visible');
    expect(update).toHaveBeenCalledTimes(2);
  });

  it('offers a dismissed update again on resume while it still waits', () => {
    const onWaiting = vi.fn();
    const registration = {
      update: vi.fn(() => Promise.resolve()),
      waiting: {},
      installing: null,
    } as unknown as ServiceWorkerRegistration;
    const stop = startUpdateChecks(registration, { onWaiting });
    setVisibility('hidden');
    expect(onWaiting).not.toHaveBeenCalled();
    setVisibility('visible');
    expect(onWaiting).toHaveBeenCalledTimes(1);
    stop();
  });

  it('swallows a failed check', async () => {
    let clock = 0;
    const update = vi.fn(() => Promise.reject(new Error('offline')));
    const registration = {
      update,
      waiting: null,
      installing: null,
    } as unknown as ServiceWorkerRegistration;
    const stop = startUpdateChecks(registration, { minGapMs: 0, now: () => (clock += 1) });
    setVisibility('visible');
    await Promise.resolve();
    expect(update).toHaveBeenCalledTimes(1);
    stop();
  });
});
