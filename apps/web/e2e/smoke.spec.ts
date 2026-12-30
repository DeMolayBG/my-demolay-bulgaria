import { expect, test } from '@playwright/test';

import { href, LANGS, WEB_ROUTES } from '../src/lib/routes';

import { stubEnquiry, TURNSTILE_REQUEST } from './enquiryStub';
import { collectProblems } from './problems';

test('/ goes to the Bulgarian home page', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/bg$/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'bg');
});

for (const lang of LANGS) {
  test(`every page opens in ${lang} without a problem`, async ({ page }) => {
    const problems = collectProblems(page);
    await stubEnquiry(page);
    for (const route of WEB_ROUTES) {
      const response = await page.goto(href(lang, route));
      expect(response?.status(), route).toBe(200);
      await expect(page.locator('html')).toHaveAttribute('lang', lang);
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
      expect(response?.headers()['content-security-policy']).toMatch(/script-src 'self' 'nonce-/);
    }
    expect(problems.filter((p) => p !== TURNSTILE_REQUEST)).toEqual([]);
  });
}
