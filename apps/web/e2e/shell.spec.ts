import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

import { collectProblems } from './problems';

/** Chromium logs the 404 of the page itself; anything else is a fault. */
const OWN_404 = /^error: Failed to load resource: .* 404/;

async function noSidewaysScroll(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBe(0);
}

const MISSING = [
  ['/de', 'bg'],
  ['/de/about', 'bg'],
  ['/nothing', 'bg'],
  ['/nothing.png', 'bg'],
  ['/bg/nothing', 'bg'],
  ['/en/nothing/else', 'en'],
] as const;

for (const [address, lang] of MISSING) {
  test(`${address} is a 404 inside the layout, in ${lang}`, async ({ page }) => {
    const problems = collectProblems(page);
    const response = await page.goto(address);
    expect(response?.status()).toBe(404);
    // The server's own HTML is complete, so it reads without JavaScript too.
    expect(await response?.text()).toContain(`<html lang="${lang}"`);
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(page.getByRole('banner')).toBeVisible();
    await expect(page.getByRole('contentinfo')).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(problems.filter((problem) => !OWN_404.test(problem))).toEqual([]);
  });
}

for (const [path, lang] of [
  ['/bg', 'bg'],
  ['/en/about', 'en'],
  ['/bg/nothing', 'bg'],
] as const) {
  test(`${path} passes axe, contrast included, without sideways scroll`, async ({ page }) => {
    await page.goto(path);
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    for (const width of [320, 360, 768, 1200]) {
      await page.setViewportSize({ width, height: 800 });
      await noSidewaysScroll(page);
    }
  });
}

test('the brand typefaces are served by the site itself', async ({ page }) => {
  // A page with a display headline, so both faces are asked for.
  await page.goto('/en/nothing');
  await page.waitForLoadState('networkidle');
  const loaded = await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family);
  });
  expect(loaded).toEqual(expect.arrayContaining(['Lato', 'Bebas Neue']));
});

test('the menu reaches another page', async ({ page, isMobile }) => {
  const problems = collectProblems(page);
  await page.goto('/bg');
  if (isMobile) {
    await page.locator('header summary').click();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  }
  await page.getByRole('link', { name: 'За нас' }).click();
  await expect(page).toHaveURL(/\/bg\/about$/);
  expect(problems).toEqual([]);
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the language switch goes to the same page', async ({ page }) => {
    await page.goto('/bg/parents');
    await page.getByRole('link', { name: 'English' }).click();
    await expect(page).toHaveURL(/\/en\/parents$/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  });

  test('the phone menu still opens', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'the menu is a button on narrow screens only');
    await page.goto('/en');
    await page.locator('header summary').click();
    await expect(page.getByRole('link', { name: 'Charity' })).toBeVisible();
  });

  test('the join page says why there is no form and offers Facebook', async ({ page }) => {
    await page.goto('/en/join');
    // Playwright's text and role locators skip what is inside <noscript>.
    await expect(page.locator('noscript p').first()).toContainText('The form needs JavaScript.');
    const link = page.locator('noscript a');
    await expect(link).toBeVisible();
    await expect(link).toHaveText('You can also write to us on Facebook');
    await expect(link).toHaveAttribute('href', 'https://www.facebook.com/demolaybulgaria/');
  });
});
