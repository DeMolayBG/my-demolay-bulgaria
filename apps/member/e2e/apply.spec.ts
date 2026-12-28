import { expect, test } from '@playwright/test';

import { collectConsoleProblems, signIn } from './governanceHelpers';

/** Applications (M2h.10): a parent applies at /apply, the Chairman reviews it. */
test('a parent applies and the Chairman finds the application', async ({ page }) => {
  const problems = collectConsoleProblems(page);

  await page.goto('/apply?chapter=ch-1');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Apply to join DeMolay' }),
  ).toBeVisible();
  await page.getByLabel(/^First name \(Latin/).fill('Lyubomir');
  await page.getByLabel(/^Last name \(Latin/).fill('Endtoendov');
  await page.getByLabel(/^Date of birth/).fill('2011-03-14');
  await page.getByLabel(/^E-mail/).fill('lyubomir.endtoendov@example.org');
  await page.getByLabel(/^Name of the parent/).fill('Vesela Endtoendova');
  await page.getByLabel(/^Parent's e-mail/).fill('vesela.endtoendova@example.org');
  await page.getByLabel(/^Parent's phone/).fill('+359 000 000 901');
  await page.getByRole('checkbox', { name: /As the parent or guardian, I agree/ }).check();
  await page.getByLabel(/^Do you believe/).fill('Yes.');
  await page.getByRole('textbox', { name: /^Sponsor\s*$/ }).fill('Ognyan Endtoendov');
  await page.getByRole('checkbox', { name: /I have read how the data/ }).check();
  await page.getByRole('button', { name: 'Send the application' }).click();
  await expect(page.getByRole('heading', { name: 'Application sent' })).toBeVisible();
  await expect(page.getByTestId('reference')).toHaveText(/^[A-HJ-NP-Z2-9]{8}$/);

  await signIn(page, 'advisor.demo', 'Demo!Advisor2026');
  await page.goto('/applications');
  const table = page.getByRole('table', { name: 'Membership applications' });
  await table.getByText('Lyubomir Endtoendov').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Lyubomir Endtoendov' })).toBeVisible();
  await page.getByRole('button', { name: 'Start review' }).click();
  await expect(page.getByText('In review').first()).toBeVisible();

  expect(problems).toEqual([]);
});
