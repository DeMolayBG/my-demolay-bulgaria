import { expect, test } from './fixtures';

import { collectConsoleProblems, signIn } from './governanceHelpers';

/** The "Public site" card of an event (M5.10): the Chairman shows the event and removes it again. */
test('the Chairman puts an event on the public website and removes it', async ({ page }) => {
  const problems = collectConsoleProblems(page);

  await signIn(page, 'advisor.demo', 'Demo!Advisor2026');
  await page.goto('/events/ev-ch1-installation');
  const card = page.getByRole('region', { name: 'Public site' });
  await expect(card.getByText('This event is not on the public website.')).toBeVisible();
  await expect(card.getByLabel('City (English)')).toHaveValue('Sofia');
  await expect(card.getByTestId('public-preview-bg')).toContainText('София');

  await card.getByRole('button', { name: 'Show on the public website' }).click();
  await expect(card.getByText('This event is on the public website.')).toBeVisible();
  await card.getByRole('button', { name: 'Remove from the public website' }).click();
  await expect(card.getByText('This event is not on the public website.')).toBeVisible();

  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
  expect(problems).toEqual([]);
});

test('a member sees no public-site card', async ({ page }) => {
  const problems = collectConsoleProblems(page);

  await signIn(page, 'member.demo', 'Demo!Member2026');
  await page.goto('/events/ev-ch1-installation');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Public site' })).toHaveCount(0);

  expect(problems).toEqual([]);
});
