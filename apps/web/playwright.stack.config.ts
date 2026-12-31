import { defineConfig, devices } from '@playwright/test';

import { stack } from './e2e/stack/env';

/**
 * The website against the local full Supabase stack (M5.8):
 *   export DM_SLOT=9 DM_STACK=full
 *   scripts/db-slot.sh up && scripts/db-slot.sh reset && npm run stack:prepare
 *   npm run test:e2e:stack -w @demolay-bg/web
 * A production build served on port 3000, the website origin the local enquiry function answers
 * (WEB_ORIGINS in supabase/functions/.env.example). Only the publishable key reaches the server.
 */
const PORT = 3000;
const BASE_URL = `http://localhost:${PORT}`;
const { url, publishableKey } = stack();

export default defineConfig({
  testDir: './e2e/stack',
  outputDir: './test-results/stack',
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  timeout: 60_000,
  expect: { timeout: 7_000 },
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    locale: 'en-GB',
    timezoneId: 'Europe/Sofia',
  },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: `npm run build && npm run start -- --port ${PORT}`,
    url: `${BASE_URL}/bg`,
    // Never a server that is already there: it could be the one with the fictional fixtures.
    reuseExistingServer: false,
    timeout: 240_000,
    env: {
      WEB_ENV: 'development',
      WEB_DATA: 'supabase',
      SUPABASE_URL: url,
      SUPABASE_PUBLISHABLE_KEY: publishableKey,
      NEXT_PUBLIC_SITE_URL: BASE_URL,
      NEXT_PUBLIC_ENQUIRY_URL: `${url}/functions/v1/enquiry-submit`,
      NEXT_TELEMETRY_DISABLED: '1',
    },
  },
});
