import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

import { href, LANGS, type WebRoute } from '../src/lib/routes';

import { collectProblems } from './problems';

const PAGES: WebRoute[] = [
  '/',
  '/about',
  '/programmes',
  '/charity',
  '/donate',
  '/parents',
  '/privacy',
];

for (const lang of LANGS) {
  test(`the written pages pass axe without sideways scroll in ${lang}`, async ({ page }) => {
    const problems = collectProblems(page);
    for (const route of PAGES) {
      await page.goto(href(lang, route));
      expect((await new AxeBuilder({ page }).analyze()).violations, route).toEqual([]);
      for (const width of [320, 360, 1200]) {
        await page.setViewportSize({ width, height: 800 });
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
          ),
          `${route} at ${width}`,
        ).toBe(0);
      }
    }
    expect(problems).toEqual([]);
  });
}

test('no Bulgarian title is broken inside a word on a phone', async ({ page }) => {
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 800 });
    for (const route of PAGES.filter((r) => r !== '/')) {
      await page.goto(href('bg', route));
      const broken = await page.getByRole('heading', { level: 1 }).evaluate((h1) => {
        const text = h1.firstChild as Text;
        return [...text.data.matchAll(/\S+/g)].some((word) => {
          const range = document.createRange();
          range.setStart(text, word.index);
          range.setEnd(text, word.index + word[0].length);
          return range.getClientRects().length > 1;
        });
      });
      expect(broken, `${route} at ${width}`).toBe(false);
    }
  }
});

test('the IBAN is copied and the copy is announced', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const problems = collectProblems(page);
  await page.goto('/bg/donate');
  await page.getByRole('button', { name: 'Копирай IBAN' }).click();
  await expect(page.getByRole('status')).toHaveText('IBAN е копиран.');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^BG\d{2}[A-Z0-9]+$/);
  expect(problems).toEqual([]);
});
