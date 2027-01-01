import path from 'node:path';

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

/** Unit and component tests (jsdom). An async server component is tested as `render(await Page(props))`. */
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@web': path.resolve(import.meta.dirname, 'src'),
      '@db': path.resolve(import.meta.dirname, '../../supabase'),
    },
  },
  test: {
    environment: 'jsdom',
    globals: false,
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.ts'],
    css: false,
    restoreMocks: true,
    testTimeout: 20_000,
    env: { WEB_ENV: 'development', WEB_DATA: 'fixtures' },
  },
});
