import { useLayoutEffect, type RefObject } from 'react';

/** Set on the page while a panel stands in the toasts' corner: how far the panel reaches up from the bottom. */
const TOAST_FLOOR = '--toast-floor';

/** The toasts' distance from the bottom: the usual one, or just above the panel standing there. */
export function aboveToastFloor(usual: string): string {
  return `max(${usual}, calc(var(${TOAST_FLOOR}, 0px) + 12px))`;
}

/**
 * Keeps toasts above a panel fixed to the bottom of the screen (the role tour) while it is open. They
 * share a corner, and toasts lie on top, so without this they cover the panel's buttons.
 */
export function useToastsAbove(panelRef: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    const { style } = document.documentElement;
    const update = () => {
      const fromBottom = Number.parseFloat(getComputedStyle(panel).bottom) || 0;
      style.setProperty(TOAST_FLOOR, `${panel.offsetHeight + fromBottom}px`);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(panel);
    return () => {
      observer.disconnect();
      style.removeProperty(TOAST_FLOOR);
    };
  }, [panelRef]);
}
