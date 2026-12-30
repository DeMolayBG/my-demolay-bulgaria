import { expect, test, type Page } from '@playwright/test';

import { href, LANGS, WEB_ROUTES } from '../src/lib/routes';

/** Console errors and warnings, page errors and requests to another host. */
export function collectProblems(page: Page): string[] {
  const problems: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning')
      problems.push(`${message.type()}: ${message.text()}`);
  });
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.protocol.startsWith('http') && url.hostname !== 'localhost')
      problems.push(`request to ${url.host}`);
  });
  return problems;
}

test('/ goes to the Bulgarian home page', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/bg$/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'bg');
});

for (const lang of LANGS) {
  test(`every page opens in ${lang} without a problem`, async ({ page }) => {
    const problems = collectProblems(page);
    for (const route of WEB_ROUTES) {
      const response = await page.goto(href(lang, route));
      expect(response?.status(), route).toBe(200);
      await expect(page.locator('html')).toHaveAttribute('lang', lang);
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
      expect(response?.headers()['content-security-policy']).toMatch(/script-src 'self' 'nonce-/);
    }
    expect(problems).toEqual([]);
  });
}
