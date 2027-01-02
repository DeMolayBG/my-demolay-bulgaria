import { expect, test, type BrowserContext, type Page } from './fixtures';

/**
 * The member app as an installed app (DECISIONS 2027-01-02 "Installed app: updates, offline and
 * sessions"): manifest, offline start, the offline page, and recovery from a page chunk that a new
 * deployment removed. The build uses the demo backend, so "offline" here proves the app shell and the
 * start-up path; the Supabase-side network failures are covered in Vitest (SessionUnavailable.test).
 */

function collectConsoleProblems(page: Page, allowed: RegExp[] = []): string[] {
  const problems: string[] = [];
  page.on('console', (message) => {
    if (message.type() !== 'error' && message.type() !== 'warning') return;
    const text = message.text();
    if (allowed.some((pattern) => pattern.test(text))) return;
    problems.push(`${message.type()}: ${text}`);
  });
  page.on('pageerror', (error) => {
    if (allowed.some((pattern) => pattern.test(error.message))) return;
    problems.push(`pageerror: ${error.message}`);
  });
  return problems;
}

async function signIn(page: Page) {
  await page.goto('/login');
  await page.getByLabel('Username').fill('member.demo');
  await page.getByRole('textbox', { name: 'Password' }).fill('Demo!Member2026');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { level: 1, name: /Martin$/ })).toBeVisible();
}

/** Waits until the service worker has installed and controls the page (the app shell is cached). */
async function untilControlled(page: Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (navigator.serviceWorker.controller) return;
    await new Promise<void>((resolve) => {
      navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true });
    });
  });
}

test('the manifest makes a complete installable app (Android and iOS)', async ({
  page,
  request,
}) => {
  const response = await request.get('/manifest.webmanifest');
  expect(response.ok()).toBe(true);
  const manifest = (await response.json()) as {
    id: string;
    start_url: string;
    scope: string;
    display: string;
    theme_color: string;
    background_color: string;
    lang: string;
    icons: { src: string; sizes: string; purpose?: string }[];
  };
  expect(manifest).toMatchObject({
    id: '/',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    lang: 'bg',
  });
  expect(manifest.theme_color).toMatch(/^#[0-9a-f]{6}$/i);
  expect(manifest.background_color).toMatch(/^#[0-9a-f]{6}$/i);
  const sizes = manifest.icons.map((icon) => `${icon.sizes}:${icon.purpose ?? 'any'}`);
  expect(sizes).toEqual(expect.arrayContaining(['192x192:any', '512x512:any', '512x512:maskable']));
  for (const icon of manifest.icons) {
    const file = await request.get(`/${icon.src.replace(/^\//, '')}`);
    expect(file.ok(), icon.src).toBe(true);
  }

  await page.goto('/login');
  // iOS reads the home-screen icon and the standalone look from the page, not the manifest.
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveCount(1);
  await expect(page.locator('meta[name="viewport"]')).toHaveAttribute(
    'content',
    /viewport-fit=cover/,
  );
});

test.describe('offline', () => {
  test('the installed app opens offline: the app, not a white screen or an endless loader', async ({
    page,
    context,
  }) => {
    const problems = collectConsoleProblems(page, [
      /ERR_INTERNET_DISCONNECTED/,
      /Failed to load resource/,
    ]);
    await signIn(page);
    await untilControlled(page);

    await context.setOffline(true);
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: /Martin$/ })).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: "You're offline" })).toBeVisible();

    await context.setOffline(false);
    await expect(page.getByText("You're back online.")).toBeVisible();
    expect(problems).toEqual([]);
  });

  test('a page the app cannot show offline gets the Bulgarian-first offline page', async ({
    page,
    context,
  }) => {
    const problems = collectConsoleProblems(page, [
      /ERR_INTERNET_DISCONNECTED/,
      /Failed to load resource/,
    ]);
    await page.goto('/login');
    await untilControlled(page);

    await context.setOffline(true);
    await page.goto('/docs/handbook.pdf');
    await expect(page.locator('html')).toHaveAttribute('lang', 'bg');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Няма връзка с интернет' }),
    ).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: "You're offline" })).toBeVisible();
    // A plain link (the CSP blocks inline script): it loads the same address again.
    const retry = page.getByRole('link', { name: /Опитай отново/ });
    await expect(retry).toBeVisible();

    await context.setOffline(false);
    const reloaded = page.waitForEvent('framenavigated');
    await retry.click();
    expect((await reloaded).url()).toMatch(/\/docs\/handbook\.pdf$/);
    expect(problems).toEqual([]);
  });
});

test.describe('a page chunk removed by a new deployment', () => {
  // Without a service worker the browser asks the server for the chunk, which is gone (aborted here).
  test.use({ serviceWorkers: 'block' });

  async function loseEventsChunk(context: BrowserContext) {
    await context.route(/\/assets\/EventsPage-[^/]+\.js$/, (route) => route.abort());
  }

  test('reloads once by itself, then offers Reload instead of looping', async ({
    page,
    context,
  }) => {
    const problems = collectConsoleProblems(page, [
      /Failed to load resource/,
      /dynamically imported module|Importing a module script failed/,
      /ERR_FAILED/,
      /Service Worker registration blocked by Playwright/,
    ]);
    await signIn(page);
    await loseEventsChunk(context);

    // Counts page loads by their document request: a reload can start before the first load event.
    let loads = 0;
    page.on('request', (request) => {
      if (request.resourceType() === 'document' && new URL(request.url()).pathname === '/events') {
        loads += 1;
      }
    });
    await page.goto('/events');
    await expect(
      page.getByRole('heading', { level: 1, name: 'A newer version is available' }),
    ).toBeVisible();
    // The first load, and exactly one automatic reload.
    await expect.poll(() => loads).toBe(2);
    await page.waitForTimeout(1500);
    expect(loads).toBe(2);

    // The chunk is back (the new version is live): Reload shows the page.
    await context.unrouteAll();
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Events' })).toBeVisible();
    expect(problems).toEqual([]);
  });
});

test('"Remember me" is ticked in the installed app and unticked in a browser tab', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);
  await page.goto('/login');
  const remember = page.getByRole('checkbox', { name: 'Remember me' });
  await expect(remember).not.toBeChecked();

  // An iOS home-screen app reports `navigator.standalone`; Playwright cannot emulate display-mode.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'standalone', { value: true, configurable: true });
  });
  await page.reload();
  await expect(remember).toBeChecked();
  await remember.click();
  await expect(remember).not.toBeChecked();
  expect(problems).toEqual([]);
});
