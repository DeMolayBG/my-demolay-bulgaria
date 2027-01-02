import { readFileSync } from 'node:fs';
import path from 'node:path';
import { runInNewContext } from 'node:vm';

import { describe, expect, it, vi } from 'vitest';

/**
 * public/push-sw.js (imported by the generated service worker) run against a fake worker scope:
 * a tapped notification must always open its link, also when the app is closed or the open window
 * is not controlled by the worker.
 */
const SOURCE = readFileSync(
  path.resolve(import.meta.dirname, '../../../../public/push-sw.js'),
  'utf8',
);
const ORIGIN = 'https://my.demolay.bg';

type Handler = (event: unknown) => void;

interface FakeWindow {
  url: string;
  focused?: boolean;
  visibilityState?: string;
  focus: ReturnType<typeof vi.fn>;
  navigate?: ReturnType<typeof vi.fn>;
  postMessage: ReturnType<typeof vi.fn>;
}

function loadWorker(windows: FakeWindow[]) {
  const handlers = new Map<string, Handler>();
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, handler: Handler) => handlers.set(type, handler),
    registration: { showNotification: vi.fn(() => Promise.resolve()) },
    clients: {
      matchAll: vi.fn(() => Promise.resolve(windows)),
      openWindow: vi.fn(() => Promise.resolve(null)),
    },
  };
  runInNewContext(SOURCE, { self, URL, MessageChannel, setTimeout, clearTimeout });
  return { self, handlers };
}

/** Dispatches a notificationclick and waits for everything it waits on. */
async function tap(worker: ReturnType<typeof loadWorker>, link: unknown) {
  let done: Promise<unknown> = Promise.resolve();
  const close = vi.fn();
  worker.handlers.get('notificationclick')?.({
    notification: { close, data: { link } },
    waitUntil: (promise: Promise<unknown>) => {
      done = promise;
    },
  });
  await done;
  expect(close).toHaveBeenCalled();
}

/** A window whose page answers the worker's "open-link" message (the app's listener). */
function answeringWindow(over: Partial<FakeWindow> = {}): FakeWindow {
  return {
    url: `${ORIGIN}/home`,
    visibilityState: 'visible',
    focus: vi.fn(() => Promise.resolve()),
    navigate: vi.fn(() => Promise.resolve({})),
    postMessage: vi.fn((_message: unknown, ports: MessagePort[]) =>
      ports[0]?.postMessage('opened'),
    ),
    ...over,
  };
}

/** A window whose page does not answer (an older page, or still starting). */
function silentWindow(over: Partial<FakeWindow> = {}): FakeWindow {
  return answeringWindow({ postMessage: vi.fn(), ...over });
}

describe('push-sw.js › notificationclick', () => {
  it('opens a new window at the link when the app is closed', async () => {
    const worker = loadWorker([]);
    await tap(worker, '/messages?c=3f1c');
    expect(worker.self.clients.openWindow).toHaveBeenCalledWith(`${ORIGIN}/messages?c=3f1c`);
  });

  it('shows the link in place in an open window that answers', async () => {
    const win = answeringWindow();
    const worker = loadWorker([win]);
    await tap(worker, '/events/e-1');
    expect(win.focus).toHaveBeenCalled();
    // The message comes from the worker's own realm: compare by value.
    const [message, ports] = win.postMessage.mock.calls[0] as [unknown, unknown[]];
    expect(JSON.parse(JSON.stringify(message))).toEqual({ type: 'open-link', link: '/events/e-1' });
    expect(ports).toHaveLength(1);
    expect(win.navigate).not.toHaveBeenCalled();
    expect(worker.self.clients.openWindow).not.toHaveBeenCalled();
  });

  it('loads the page in the window when it does not answer', async () => {
    vi.useFakeTimers();
    const win = silentWindow();
    const worker = loadWorker([win]);
    const done = tap(worker, '/news/p-9');
    await vi.advanceTimersByTimeAsync(2000);
    await done;
    vi.useRealTimers();
    expect(win.navigate).toHaveBeenCalledWith(`${ORIGIN}/news/p-9`);
    expect(worker.self.clients.openWindow).not.toHaveBeenCalled();
  });

  it('opens a new window when the open one refuses navigate (not controlled)', async () => {
    vi.useFakeTimers();
    const win = silentWindow({ navigate: vi.fn(() => Promise.reject(new TypeError('no'))) });
    const worker = loadWorker([win]);
    const done = tap(worker, '/messages?c=9');
    await vi.advanceTimersByTimeAsync(2000);
    await done;
    vi.useRealTimers();
    expect(worker.self.clients.openWindow).toHaveBeenCalledWith(`${ORIGIN}/messages?c=9`);
  });

  it('prefers the visible window of the app, and ignores other sites', async () => {
    const hidden = answeringWindow({ visibilityState: 'hidden' });
    const visible = answeringWindow({ url: `${ORIGIN}/feed` });
    const other = answeringWindow({ url: 'https://elsewhere.example/', focused: true });
    const worker = loadWorker([other, hidden, visible]);
    await tap(worker, '/feed');
    expect(visible.postMessage).toHaveBeenCalled();
    expect(hidden.postMessage).not.toHaveBeenCalled();
    expect(other.postMessage).not.toHaveBeenCalled();
  });

  it.each([['//evil.example/x'], ['https://evil.example/'], [42], [undefined]])(
    'opens the home page for a link that is not an app path: %s',
    async (link) => {
      const worker = loadWorker([]);
      await tap(worker, link);
      expect(worker.self.clients.openWindow).toHaveBeenCalledWith(`${ORIGIN}/`);
    },
  );
});

describe('push-sw.js › push', () => {
  it('shows only the title and keeps the link for the tap (no message text)', async () => {
    const worker = loadWorker([]);
    let done: Promise<unknown> = Promise.resolve();
    worker.handlers.get('push')?.({
      data: {
        json: () => ({
          title: 'Ново съобщение в My DeMolay',
          link: '/messages?c=1',
          body: 'secret',
        }),
      },
      waitUntil: (promise: Promise<unknown>) => {
        done = promise;
      },
    });
    await done;
    const [title, options] = worker.self.registration.showNotification.mock.calls[0] as unknown as [
      string,
      Record<string, unknown>,
    ];
    expect(title).toBe('Ново съобщение в My DeMolay');
    expect(options.data).toEqual({ link: '/messages?c=1' });
    expect(options).not.toHaveProperty('body');
  });

  it('falls back to a plain title for a payload it cannot read', async () => {
    const worker = loadWorker([]);
    let done: Promise<unknown> = Promise.resolve();
    worker.handlers.get('push')?.({
      data: {
        json: () => {
          throw new SyntaxError('bad');
        },
      },
      waitUntil: (promise: Promise<unknown>) => {
        done = promise;
      },
    });
    await done;
    expect(worker.self.registration.showNotification).toHaveBeenCalledWith(
      'My DeMolay',
      expect.objectContaining({ data: { link: '/' } }),
    );
  });
});
