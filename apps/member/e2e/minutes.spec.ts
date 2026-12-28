import { expect, test } from '@playwright/test';

import { collectConsoleProblems, signIn, signOut } from './governanceHelpers';

/**
 * Minutes (M2e.3, M2e.4): the Scribe opens the draft and saves it, then the national administrator
 * approves the submitted minutes and a member reads the list without drafting actions.
 */
test('the Scribe saves the draft and the administrator approves the submitted minutes', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);

  await signIn(page, 'officer.demo', 'Demo!Officer2026');
  await page.goto('/minutes');
  await expect(page.getByRole('table', { name: 'Minutes of the chapter' })).toBeVisible();
  await page.getByRole('main').getByRole('link', { name: 'Edit' }).click();
  await expect(page.getByText('Draft', { exact: true })).toBeVisible();
  await page.getByRole('main').getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByRole('heading', { name: 'Attendance list' })).toBeVisible();
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByText('Draft saved.')).toBeVisible();
  await signOut(page);

  await signIn(page, 'admin.demo', 'Demo!Admin2026');
  // The seeded minutes waiting for approval (fictional demo data).
  await page.goto('/minutes/min-ch1-4');
  await expect(page.getByText('Waiting for approval')).toBeVisible();
  await page.getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByText('Minutes approved.')).toBeVisible();
  await signOut(page);

  await signIn(page, 'member.demo', 'Demo!Member2026');
  await page.goto('/minutes');
  await expect(page.getByRole('table', { name: 'Minutes of the chapter' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'New minutes' })).toHaveCount(0);

  expect(problems).toEqual([]);
});
