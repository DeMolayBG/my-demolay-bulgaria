import { expect, test } from './fixtures';

import { collectConsoleProblems, signIn } from './governanceHelpers';

/** Enquiries (M5.7): the Chairman opens one from the website, answers it and undoes a mistake. */
test('the Chairman opens an enquiry and marks it answered', async ({ page }) => {
  const problems = collectConsoleProblems(page);

  await signIn(page, 'advisor.demo', 'Demo!Advisor2026');
  await page.goto('/enquiries');
  await expect(page.getByRole('heading', { level: 1, name: 'Enquiries' })).toBeVisible();
  const table = page.getByRole('table', { name: 'Enquiries from the website' });
  await table.getByText('Боян').click();

  await expect(page.getByRole('heading', { level: 1, name: 'Боян' })).toBeVisible();
  await expect(page.getByText('Under 14: contact the parent')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Write an email' })).toHaveAttribute(
    'href',
    /^mailto:parent\.primerova@example\.org\?/,
  );
  await expect(page.getByRole('link', { name: 'Call' })).toHaveAttribute(
    'href',
    'tel:+359000000902',
  );

  await page.getByRole('button', { name: 'Mark as answered' }).click();
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.getByRole('button', { name: 'Mark as answered' }).click();
  await expect(page.getByRole('button', { name: 'Reopen' })).toBeVisible();

  await page.getByRole('link', { name: 'Back to enquiries' }).click();
  await page.getByRole('radio', { name: 'Answered' }).click();
  await expect(table.getByText('Боян')).toBeVisible();

  expect(problems).toEqual([]);
});

test('a member cannot open the enquiries', async ({ page }) => {
  const problems = collectConsoleProblems(page);

  await signIn(page, 'member.demo', 'Demo!Member2026');
  await page.goto('/enquiries');
  await expect(
    page.getByRole('heading', { name: "You don't have access to this page" }),
  ).toBeVisible();
  await expect(page.getByText('Kamen Primerov')).toHaveCount(0);

  expect(problems).toEqual([]);
});
