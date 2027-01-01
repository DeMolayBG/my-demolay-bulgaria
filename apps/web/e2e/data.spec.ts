import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

import { collectProblems } from './problems';

/** The pages built from the public views, served with the fictional data. */
for (const lang of ['bg', 'en'] as const) {
  test(`chapters, news and events in ${lang}`, async ({ page }) => {
    const problems = collectProblems(page);
    for (const path of [
      'chapters',
      'chapters/demo-sofia',
      'news',
      'news?page=2',
      'news/demo-news-1',
      'events',
    ]) {
      const response = await page.goto(`/${lang}/${path}`);
      expect(response?.status(), path).toBe(200);
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
      expect((await new AxeBuilder({ page }).analyze()).violations, path).toEqual([]);
      await page.setViewportSize({ width: 320, height: 800 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
        path,
      ).toBe(0);
    }
    expect(problems).toEqual([]);
  });
}

test('a news item or chapter that does not exist is a 404', async ({ page }) => {
  for (const path of ['/bg/news/nothing-here', '/en/chapters/nothing-here']) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(404);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(page.locator('html')).toHaveAttribute('lang', path.slice(1, 3));
    await expect(page.getByRole('contentinfo')).toBeVisible();
  }
});
