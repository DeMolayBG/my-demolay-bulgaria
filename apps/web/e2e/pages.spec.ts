import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

import { href, LANGS, WEB_ROUTES } from '../src/lib/routes';

import { stubEnquiry, TURNSTILE_REQUEST } from './enquiryStub';
import { collectProblems } from './problems';

/*
 * The gate of every page (M5.8), at the desktop and the phone size of the two projects: no console
 * error, no axe violation, no sideways scroll, no request to another host (Turnstile on `/join`
 * excepted, and here answered by a stub) and no email address anywhere in the served HTML.
 */
const PAGES = [
  ...WEB_ROUTES,
  '/chapters/demo-sofia' as const,
  // The newest demo item holds HTML, which must be shown as text.
  '/news/demo-news-1' as const,
];

for (const lang of LANGS) {
  test(`every page meets the gate in ${lang}`, async ({ page }) => {
    test.setTimeout(90_000);
    const problems = collectProblems(page);
    await stubEnquiry(page);
    for (const route of PAGES) {
      const address = href(lang, route);
      const response = await page.goto(address);
      expect(response?.status(), address).toBe(200);
      await page.waitForLoadState('networkidle');
      await expect(page.locator('html'), address).toHaveAttribute('lang', lang);
      expect((await new AxeBuilder({ page }).analyze()).violations, address).toEqual([]);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
        address,
      ).toBe(0);
      expect(await response?.text(), address).not.toMatch(
        /[A-Za-z0-9._%+-]+@(?!example\.)[A-Za-z0-9-]+\.[A-Za-z]{2,}(?!\w)(?<!\.(png|jpg|webp))/,
      );
      expect(
        problems.filter((p) => !(route === '/join' && p === TURNSTILE_REQUEST)),
        address,
      ).toEqual([]);
      problems.length = 0;
    }
  });
}
