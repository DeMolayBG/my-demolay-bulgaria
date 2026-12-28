import { expect, test } from '@playwright/test';

import { collectConsoleProblems, signIn } from './governanceHelpers';

/** About your chapter (M2e.5): the Chairman answers an office question on My chapter. */
test('the Chairman answers an office question from the My chapter card', async ({ page }) => {
  const problems = collectConsoleProblems(page);

  await signIn(page, 'advisor.demo', 'Demo!Advisor2026');
  await page.goto('/chapter');
  await page.getByRole('button', { name: 'Answer the questions' }).click();
  await page.getByRole('combobox', { name: 'Who is your First Preceptor?' }).click();
  await page.getByRole('option', { name: 'Nobody at the moment' }).click();
  await page.getByRole('button', { name: 'Save answers' }).click();
  await expect(page.getByText('Answers saved.')).toBeVisible();

  expect(problems).toEqual([]);
});
