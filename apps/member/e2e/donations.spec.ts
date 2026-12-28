import { expect, test } from './fixtures';

import {
  ADMIN,
  collectConsoleProblems,
  DENIED,
  MEMBER,
  noHorizontalScroll,
  PARENT,
  signIn,
} from './duesHelpers';

/**
 * In-app donations on the mock backend (owner, 2026-12-29). The mock build has card payments off, so the page offers the
 * bank transfer with the reason „Дарение“; the form still checks the amount. A member sees only their own gift and no
 * totals link; a parent stops the demo monthly donation; the administrator reads the totals per month, with no donor
 * named. No console errors; desktop and 390 px projects.
 */

test('a member sees the form, the bank transfer and only their own donation', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  await signIn(page, MEMBER);
  await page.goto('/donate');
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { name: 'Donate', level: 1 })).toBeVisible();
  await expect(main.getByText('In all: €20.00')).toBeVisible();
  await expect(main.getByRole('cell', { name: 'One-off' })).toBeVisible();
  await expect(main.getByRole('link', { name: 'Donation totals' })).toHaveCount(0);

  await expect(
    main.getByText('Card payment is not available yet. You can donate by bank transfer.'),
  ).toBeVisible();
  await expect(main.getByRole('button', { name: 'Donate €20.00' })).toBeDisabled();
  await expect(main.getByRole('heading', { name: 'Donate by bank transfer' })).toBeVisible();

  await main.getByLabel('Every month').check();
  await expect(main.getByRole('button', { name: 'Donate €10.00 every month' })).toBeVisible();
  await main.getByRole('radio', { name: 'Other amount in euro' }).check();
  const other = main.getByRole('textbox', { name: 'Other amount in euro' });
  await other.fill('80');
  await other.blur();
  await expect(main.getByText('Enter €5.00 to €50.00 in whole euros.')).toBeVisible();

  await noHorizontalScroll(page);
  expect(problems).toEqual([]);
});

test('a member cannot open the donation totals', async ({ page }) => {
  await signIn(page, MEMBER);
  await page.goto('/donate/report');
  await expect(page.getByText(DENIED)).toBeVisible();
});

test('a parent stops the monthly donation', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  await signIn(page, PARENT);
  await page.goto('/donate');
  const main = page.getByRole('main');
  await expect(main.getByText(/^€10\.00 every month since /)).toBeVisible();
  await expect(main.getByText('In all: €20.00')).toBeVisible();

  await main.getByRole('button', { name: 'Stop the monthly donation' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Stop it' }).click();
  await expect(page.getByText('The monthly donation is stopped.')).toBeVisible();
  await expect(main.getByText(/^€10\.00 every month since /)).toHaveCount(0);
  await expect(main.getByText('In all: €20.00')).toBeVisible();
  expect(problems).toEqual([]);
});

test('the administrator reads the totals per month', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  await signIn(page, ADMIN);
  await page.goto('/donate');
  await page.getByRole('main').getByRole('link', { name: 'Donation totals' }).click();
  await expect(page).toHaveURL(/\/donate\/report$/);
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { name: 'Donation totals', level: 1 })).toBeVisible();
  await expect(main.getByText('1 monthly donation active now, €10.00 a month')).toBeVisible();
  await expect(main.getByText('2 donors')).toBeVisible();
  await expect(
    main.getByRole('table', { name: 'Donations per month, newest first' }),
  ).toBeVisible();
  await noHorizontalScroll(page);
  expect(problems).toEqual([]);
});
