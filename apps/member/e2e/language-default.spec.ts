// The raw Playwright test on purpose: e2e/fixtures.ts starts every other spec in English.
import { expect, test } from '@playwright/test';

/** Bulgarian is the default for everyone who has not chosen a language (owner, 2026-12-28). */
test('a first visit is in Bulgarian, and a chosen English stays after a reload', async ({
  page,
}) => {
  const problems: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning')
      problems.push(`${message.type()}: ${message.text()}`);
  });
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));

  await page.goto('/login');
  await expect(page.locator('html')).toHaveAttribute('lang', 'bg');
  await expect(page.getByRole('heading', { level: 1, name: 'Вход' })).toBeVisible();

  // English is a separate chunk loaded on demand (src/i18n/index.ts): switching waits for it, so no
  // raw keys show in between.
  await page.getByRole('radio', { name: /^EN/ }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
  await expect(page.getByText(/\bauth\.[a-z]+\./)).toHaveCount(0);

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
  expect(problems).toEqual([]);
});
