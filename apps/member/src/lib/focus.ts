/**
 * Marks a non-modal panel (the role tour) whose focus a route change must leave alone: while focus is
 * inside an element with this attribute, the page heading does not take it after a navigation
 * (useRouteFocus), because the panel itself caused the navigation and the person is still using it.
 */
export const KEEP_FOCUS_ON_NAVIGATION = 'data-keep-focus-on-navigation';

/** True while focus is inside a panel marked with KEEP_FOCUS_ON_NAVIGATION. */
export function focusIsKeptOnNavigation(): boolean {
  if (typeof document === 'undefined') return false;
  const active = document.activeElement;
  return active instanceof Element && active.closest(`[${KEEP_FOCUS_ON_NAVIGATION}]`) !== null;
}
