/**
 * The content security policy, built per request with a nonce (docs/milestones/M5.md, spike 1). Next.js
 * puts inline scripts on every page; its hash option covers script files only, so a nonce is the one
 * way to keep `unsafe-inline` out of `script-src`. The price is that pages render on request.
 *
 * `style-src-attr` allows style attributes (next/image writes one); style elements need the nonce.
 */
export function contentSecurityPolicy({
  nonce,
  turnstile = false,
  connect = [],
  development = false,
}: {
  nonce: string;
  /** Allows the Turnstile script and frame; `/join` only. */
  turnstile?: boolean;
  /** Extra origins the browser may call (the enquiry function on `/join`). */
  connect?: string[];
  /** The dev server needs eval and inline styles. */
  development?: boolean;
}): string {
  const TURNSTILE = 'https://challenges.cloudflare.com';
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${turnstile ? ` ${TURNSTILE}` : ''}${development ? " 'unsafe-eval'" : ''}`,
    development ? "style-src 'self' 'unsafe-inline'" : `style-src 'self' 'nonce-${nonce}'`,
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src ${["'self'", ...(turnstile ? [TURNSTILE] : []), ...connect].join(' ')}`,
    `frame-src ${turnstile ? TURNSTILE : "'none'"}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(development ? [] : ['upgrade-insecure-requests']),
  ].join('; ');
}
