'use client';

import { useEffect, useRef } from 'react';

/** The part of Cloudflare's script this widget uses. */
interface TurnstileApi {
  render(
    container: HTMLElement,
    options: {
      sitekey: string;
      language: string;
      size: 'flexible';
      callback: (token: string) => void;
      'expired-callback': () => void;
      'error-callback': () => void;
    },
  ): string;
  remove(widgetId: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
let scriptLoad: Promise<TurnstileApi> | null = null;

/** Loads Cloudflare's script once; only `/join` allows it. */
function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  scriptLoad ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () =>
      window.turnstile ? resolve(window.turnstile) : reject(new Error('turnstile'));
    script.onerror = () => {
      scriptLoad = null;
      script.remove();
      reject(new Error('turnstile'));
    };
    document.head.appendChild(script);
  });
  return scriptLoad;
}

/**
 * The human check. A token works once: give the widget a new `key` for a new one. The function
 * verifies the token; this only collects it.
 */
export function Turnstile({
  siteKey,
  language,
  label,
  onToken,
}: {
  siteKey: string;
  language: string;
  label: string;
  onToken: (token: string | null) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const report = useRef(onToken);
  useEffect(() => {
    report.current = onToken;
  }, [onToken]);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    let cancelled = false;
    let widget: string | undefined;
    report.current(null);
    loadTurnstile()
      .then((api) => {
        if (cancelled) return;
        widget = api.render(element, {
          sitekey: siteKey,
          language,
          size: 'flexible',
          callback: (token) => report.current(token),
          'expired-callback': () => report.current(null),
          'error-callback': () => report.current(null),
        });
      })
      .catch(() => report.current(null));
    return () => {
      cancelled = true;
      if (widget && window.turnstile) window.turnstile.remove(widget);
    };
  }, [siteKey, language]);

  return <div ref={container} role="group" aria-label={label} />;
}
