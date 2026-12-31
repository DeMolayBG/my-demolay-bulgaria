import { defineConfig, devices } from '@playwright/test';

/**
 * The website's e2e suite: a production build served with the fictional data in src/fixtures.
 * `npm run test:e2e` at the root runs it after the member app's suite, on E2E_PORT + 100.
 */
const PORT = Number(
  process.env.WEB_E2E_PORT ?? (process.env.E2E_PORT ? Number(process.env.E2E_PORT) + 100 : 4273),
);
const BASE_URL = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: './e2e',
  // The suite against a local Supabase stack has its own config (playwright.stack.config.ts).
  testIgnore: 'stack/**',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI
    ? [['github'], ['html', { open: 'never' }]]
    : [['list'], ['html', { open: 'never' }]],
  timeout: 30_000,
  expect: { timeout: 7_000 },
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    locale: 'bg-BG',
    timezoneId: 'Europe/Sofia',
  },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'mobile',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 3,
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
  webServer: {
    command: `npm run build && npm run start -- --port ${PORT}`,
    url: `${BASE_URL}/bg`,
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
    env: {
      WEB_ENV: 'development',
      WEB_DATA: 'fixtures',
      NEXT_PUBLIC_SITE_URL: BASE_URL,
      // Nothing listens here and no key is real: e2e/enquiryStub.ts answers for both.
      NEXT_PUBLIC_ENQUIRY_URL: 'http://localhost:54399/functions/v1/enquiry-submit',
      NEXT_PUBLIC_TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
      NEXT_TELEMETRY_DISABLED: '1',
    },
  },
});
