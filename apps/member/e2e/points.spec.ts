import { expect, test } from '@playwright/test';

import { collectConsoleProblems, signIn, signOut } from './governanceHelpers';

/**
 * Brothers' points (M2k): the system administrator switches them on, the Scribe records an activity for a brother, and
 * the brother sees the row with its reason. Off by default; nothing from before the switch is scored, so the totals
 * below come from this flow alone.
 */
test('switched on, recorded by an officer, seen by the brother with the reason', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);

  await signIn(page, 'member.demo', 'Demo!Member2026');
  await page.goto('/chapter/points');
  await expect(page.getByText("Brothers' points are not on yet")).toBeVisible();
  await signOut(page);

  await signIn(page, 'admin.demo', 'Demo!Admin2026');
  await page.goto('/admin/chapters');
  await page.getByRole('switch', { name: "Brothers' points are on" }).click();
  await expect(page.getByText("Brothers' points are on.")).toBeVisible();
  await signOut(page);

  await signIn(page, 'officer.demo', 'Demo!Officer2026');
  await page.goto('/chapter/points');
  await page.getByRole('link', { name: "Officers' console" }).click();
  await expect(page.getByText('You act as: Scribe')).toBeVisible();
  const form = page.locator('section', {
    has: page.getByRole('heading', { name: 'Record an activity' }),
  });
  await form.getByLabel('Brother', { exact: true }).selectOption({ label: 'Martin Georgiev' });
  await form
    .getByLabel('Activity', { exact: true })
    .selectOption({ label: 'Logistics help (preparing the hall, materials) (10)' });
  await form.getByLabel('Reason', { exact: true }).fill('Prepared the hall for the ceremony');
  await form.getByRole('button', { name: 'Record' }).click();
  await expect(page.getByText('Points recorded.')).toBeVisible();
  await signOut(page);

  await signIn(page, 'member.demo', 'Demo!Member2026');
  await page.goto('/points');
  await expect(page.getByRole('heading', { name: 'My points' })).toBeVisible();
  await expect(page.getByText('Official 0 × 2 + unofficial 10 = 10')).toBeVisible();
  await expect(page.getByText('Prepared the hall for the ceremony').first()).toBeVisible();
  await page.goto('/chapter/points');
  await expect(page.getByText('Chapter total: 10')).toBeVisible();

  expect(problems).toEqual([]);
});
