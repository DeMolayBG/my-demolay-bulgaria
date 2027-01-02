import { expect, test, type Locator, type Page } from './fixtures';

import { JANUARY_2027, MEMBER, collectConsoleProblems, signIn } from './duesHelpers';

/**
 * QA round of 2027-01-02, on the phone project at 320 px in Bulgarian: the events filters show their whole value (they
 * stack full width instead of two half-width columns), and the phone sort control of a table inside a card keeps the
 * card's padding. No console errors.
 */

async function inBulgarian(page: Page) {
  // The fixture starts every tab in English; these checks are about the longer Bulgarian labels.
  await page.addInitScript(() => window.sessionStorage.setItem('mdb.lang', 'bg'));
}

/** The value of a select trigger fits its box: not cut with an ellipsis, not clamped to one line. */
async function valueFits(trigger: Locator) {
  return trigger.locator('[data-slot="select-value"]').evaluate((el) => ({
    text: el.textContent,
    fitsWidth: el.scrollWidth <= el.clientWidth,
    fitsHeight: el.scrollHeight <= el.clientHeight,
  }));
}

test.describe('narrow layout in Bulgarian', () => {
  test.skip(({ isMobile }) => !isMobile, 'phone project only');

  test('the events filters show their whole value at 320 px', async ({ page }) => {
    const problems = collectConsoleProblems(page);
    await page.setViewportSize({ width: 320, height: 640 });
    await signIn(page, MEMBER);
    await inBulgarian(page);
    await page.goto('/events');
    const main = page.getByRole('main');
    for (const label of ['Обхват', 'Обител', 'Категория']) {
      const trigger = main.getByRole('combobox', { name: label, exact: true });
      await expect(trigger).toBeVisible();
      const fit = await valueFits(trigger);
      expect(fit, `${label}: "${fit.text}"`).toMatchObject({ fitsWidth: true, fitsHeight: true });
    }
    await expect(
      main.getByRole('combobox', { name: 'Категория', exact: true }).getByText('Всички категории'),
    ).toBeVisible();
    expect(problems).toEqual([]);
  });

  test('the dues Charges card keeps its padding around the phone sort control', async ({
    page,
  }) => {
    const problems = collectConsoleProblems(page);
    await page.clock.setFixedTime(JANUARY_2027);
    await page.setViewportSize({ width: 320, height: 640 });
    await signIn(page, MEMBER);
    await inBulgarian(page);
    await page.goto('/dues');
    const card = page.getByRole('main').getByRole('region', { name: 'Начислени вноски' });
    const label = card.getByText('Подреди по', { exact: true });
    await expect(label).toBeVisible();
    const [cardBox, labelBox] = await Promise.all([card.boundingBox(), label.boundingBox()]);
    expect(cardBox && labelBox).toBeTruthy();
    expect(labelBox!.x - cardBox!.x).toBeGreaterThanOrEqual(12);
    expect(problems).toEqual([]);
  });
});
