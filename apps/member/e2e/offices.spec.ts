import { expect, test } from '@playwright/test';

import { collectConsoleProblems, signIn } from './governanceHelpers';

/** Officers (M2e.2): the Chairman records the Treasurer named in approved minutes. */
test('the Chairman records a Treasurer from approved minutes', async ({ page }) => {
  const problems = collectConsoleProblems(page);

  await signIn(page, 'advisor.demo', 'Demo!Advisor2026');
  await page.goto('/chapter/offices');
  await expect(page.getByRole('table', { name: 'Offices of the chapter' })).toBeVisible();
  // owner, 2026-12-28: the Chairman records every chapter office, never the Chairman
  await expect(page.getByRole('button', { name: 'Record Master Councillor' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Record Chapter Chairman' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Record Treasurer' }).click();
  const dialog = page.getByRole('dialog', { name: 'Record Treasurer' });
  await dialog.getByRole('combobox', { name: /^Minutes/ }).click();
  await page.getByRole('option').first().click();
  await dialog.getByRole('combobox', { name: /^Person named/ }).click();
  await page.getByRole('option', { name: /Yordan|Hristov/ }).click();
  await expect(dialog.getByText('You may record this office.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Record officer' }).click();
  await expect(page.getByText('Officer recorded.')).toBeVisible();

  expect(problems).toEqual([]);
});
