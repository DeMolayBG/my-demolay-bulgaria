import path from 'node:path';

import type { NextConfig } from 'next';

/**
 * The member app's security headers (apps/member/vercel.json). The content security policy is not
 * here: it carries a nonce, so src/proxy.ts writes it on each request.
 */
const SECURITY_HEADERS = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'DENY' },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
];

const config: NextConfig = {
  // The shared packages are TypeScript and CSS sources, not built files.
  transpilePackages: ['@demolay-bg/brand', '@demolay-bg/domain'],
  turbopack: { root: path.join(import.meta.dirname, '../..') },
  poweredByHeader: false,
  // The pages read their text from content/ on each request, so the files ship with the server.
  outputFileTracingIncludes: { '/[lang]/**': ['./content/*.md'] },
  reactStrictMode: true,
  // Fixed at build time, so that a production build does not even contain the fictional data of
  // src/fixtures (scripts/check-web-bundle.mjs).
  env: { WEB_FIXTURES: process.env.WEB_ENV === 'production' ? 'left-out' : 'built-in' },
  // Titles, canonical addresses and the robots rule belong in <head> for every visitor, so metadata
  // is never streamed into the body.
  htmlLimitedBots: /.*/,
  headers: () => Promise.resolve([{ source: '/:path*', headers: SECURITY_HEADERS }]),
};

export default config;
