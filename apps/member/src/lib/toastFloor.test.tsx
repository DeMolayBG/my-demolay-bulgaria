import { render } from '@testing-library/react';
import { useRef } from 'react';
import { describe, expect, it, onTestFinished, vi } from 'vitest';

import { aboveToastFloor, useToastsAbove } from './toastFloor';

function Panel() {
  const ref = useRef<HTMLDivElement>(null);
  useToastsAbove(ref);
  return <div ref={ref} style={{ position: 'fixed', bottom: '24px' }} />;
}

const floor = () => document.documentElement.style.getPropertyValue('--toast-floor');

describe('toasts above a panel at the bottom', () => {
  it('follows the height of the panel and is gone with it', () => {
    let resized = () => {};
    // Assigned, not stubbed with vi.stubGlobal: src/test/polyfills.ts defines it as not configurable.
    const original = globalThis.ResizeObserver;
    onTestFinished(() => {
      globalThis.ResizeObserver = original;
    });
    globalThis.ResizeObserver = class {
      constructor(callback: ResizeObserverCallback) {
        resized = () => callback([], this);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    };
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(200);
    const { unmount } = render(<Panel />);
    expect(floor()).toBe('224px');
    height.mockReturnValue(260);
    resized();
    expect(floor()).toBe('284px');
    unmount();
    expect(floor()).toBe('');
  });

  it('keeps the usual distance when no panel is open', () => {
    expect(aboveToastFloor('24px')).toBe('max(24px, calc(var(--toast-floor, 0px) + 12px))');
  });
});
