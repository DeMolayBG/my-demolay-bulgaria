import { type NextRequest, NextResponse } from 'next/server';

import { contentSecurityPolicy } from '@web/lib/csp';
import { webEnv } from '@web/lib/env';
import { DEFAULT_LANG } from '@web/lib/routes';
import { unknownAddress } from '@web/lib/unknownAddress';

/** `/join` alone may run Turnstile and call the enquiry function; no other page may. */
function joinSources(pathname: string): { turnstile?: boolean; connect?: string[] } {
  if (!/^\/(bg|en)\/join\/?$/.test(pathname)) return {};
  const { NEXT_PUBLIC_ENQUIRY_URL: enquiry } = webEnv();
  if (!enquiry) return { turnstile: true };
  const { origin, pathname: path } = new URL(enquiry);
  return { turnstile: true, connect: [`${origin}${path}`] };
}

/**
 * Sends `/` to the Bulgarian home page, answers 404 for an address no page has, and gives every page
 * its security policy with a fresh nonce.
 */
export function proxy(request: NextRequest): NextResponse {
  if (request.nextUrl.pathname === '/') {
    return NextResponse.redirect(new URL(`/${DEFAULT_LANG}`, request.url));
  }
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const policy = contentSecurityPolicy({
    nonce,
    development: process.env.NODE_ENV === 'development',
    ...joinSources(request.nextUrl.pathname),
  });
  const headers = new Headers(request.headers);
  headers.set('content-security-policy', policy);
  headers.set('x-nonce', nonce);
  const missing = unknownAddress(request.nextUrl.pathname);
  const response = missing
    ? NextResponse.rewrite(new URL(`/${missing}/missing`, request.url), {
        status: 404,
        request: { headers },
      })
    : NextResponse.next({ request: { headers } });
  response.headers.set('content-security-policy', policy);
  return response;
}

export const config = { matcher: ['/((?!_next/).*)'] };
