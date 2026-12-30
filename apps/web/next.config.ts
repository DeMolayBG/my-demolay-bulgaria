import path from 'node:path';

import type { NextConfig } from 'next';

const config: NextConfig = {
  // The shared packages are TypeScript and CSS sources, not built files.
  transpilePackages: ['@demolay-bg/brand', '@demolay-bg/domain'],
  turbopack: { root: path.join(import.meta.dirname, '../..') },
  poweredByHeader: false,
  reactStrictMode: true,
};

export default config;
