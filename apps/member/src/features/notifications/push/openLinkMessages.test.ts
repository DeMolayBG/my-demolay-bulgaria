import { describe, expect, it, vi } from 'vitest';

import { isOpenLinkMessage, listenForOpenLink } from './openLinkMessages';

function fakeContainer() {
  const startMessages = vi.fn();
  const container = Object.assign(new EventTarget(), {
    startMessages,
  }) as unknown as ServiceWorkerContainer;
  return { container, startMessages };
}

describe('listenForOpenLink', () => {
  it('navigates to the link and answers the worker', () => {
    const { container, startMessages } = fakeContainer();
    const navigate = vi.fn();
    const stop = listenForOpenLink(navigate, container);
    expect(startMessages).toHaveBeenCalled();
    const port = { postMessage: vi.fn() };
    container.dispatchEvent(
      new MessageEvent('message', {
        data: { type: 'open-link', link: '/messages?c=7' },
        ports: [port as unknown as MessagePort],
      }),
    );
    expect(navigate).toHaveBeenCalledWith('/messages?c=7');
    expect(port.postMessage).toHaveBeenCalledWith('opened');
    stop();
    container.dispatchEvent(
      new MessageEvent('message', { data: { type: 'open-link', link: '/events' } }),
    );
    expect(navigate).toHaveBeenCalledTimes(1);
  });

  it('ignores other messages and links that are not app paths', () => {
    expect(isOpenLinkMessage({ type: 'open-link', link: '//evil.example' })).toBe(false);
    expect(isOpenLinkMessage({ type: 'open-link', link: 'https://evil.example' })).toBe(false);
    expect(isOpenLinkMessage({ type: 'push-subscription-changed' })).toBe(false);
    expect(isOpenLinkMessage(null)).toBe(false);
    expect(isOpenLinkMessage({ type: 'open-link', link: '/events/1' })).toBe(true);
  });

  it('does nothing without service workers', () => {
    const stop = listenForOpenLink(vi.fn(), undefined);
    expect(() => stop()).not.toThrow();
  });
});
