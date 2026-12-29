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
  await expect(main.getByText('In all: €70.00')).toBeVisible();

  await main.getByRole('button', { name: 'Stop the monthly donation' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Stop it' }).click();
  await expect(page.getByText('The monthly donation is stopped.')).toBeVisible();
  await expect(main.getByText(/^€10\.00 every month since /)).toHaveCount(0);
  await expect(main.getByText('In all: €70.00')).toBeVisible();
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

test('a parent sees a recorded bank transfer with its receipt and changes their choices', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);
  await signIn(page, PARENT);
  await page.goto('/donate');
  const main = page.getByRole('main');
  const history = main.getByRole('table', { name: 'Your donations, newest first' });
  await expect(history.getByText('Bank transfer').first()).toBeVisible();
  await history
    .getByRole('link', { name: /^Receipt DM-D-/ })
    .first()
    .click();
  await expect(page).toHaveURL(/\/donate\/receipt\//);
  await expect(
    page.getByRole('main').getByRole('heading', { name: 'Donation receipt', level: 2 }),
  ).toBeVisible();
  await page.getByRole('main').getByRole('link', { name: 'Back to donations' }).click();

  const choices = page.getByRole('main').getByRole('region', { name: 'Your choices' });
  const named = choices.getByRole('checkbox', {
    name: 'The treasurer may see my name with my donations',
  });
  await expect(named).toBeChecked();
  await named.click();
  await choices.getByRole('button', { name: 'Save choices' }).click();
  await expect(page.getByText('Your choices are saved.')).toBeVisible();
  await noHorizontalScroll(page);
  expect(problems).toEqual([]);
});

test('the administrator records a bank transfer, switches campaigns on and exports the list', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);
  await signIn(page, ADMIN);
  await page.goto('/donate/report');
  const main = page.getByRole('main');
  await expect(
    main.getByRole('table', { name: 'Named donors, largest total first' }),
  ).toBeVisible();

  await main.getByRole('button', { name: 'Record a bank transfer' }).click();
  const dialog = page.getByRole('dialog', { name: 'Record a bank transfer donation' });
  await dialog.getByRole('textbox', { name: 'Search by name or DeM ID' }).fill('DEM-BG-10421');
  await dialog.getByRole('button', { name: /Martin Georgiev/ }).click();
  await dialog.getByRole('textbox', { name: 'Amount in EUR' }).fill('25');
  await dialog.getByRole('textbox', { name: 'Bank reference' }).fill('E2E-TRANSFER-1');
  await dialog.getByRole('button', { name: 'Check' }).click();
  await expect(dialog.getByText(/A recorded donation cannot be deleted/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Record' }).click();
  await expect(page.getByText('The transfer is recorded.')).toBeVisible();
  await expect(main.getByText(/^2 bank transfers, /)).toBeVisible();

  await main.getByRole('link', { name: 'Campaigns' }).click();
  await expect(page).toHaveURL(/\/donate\/campaigns$/);
  await expect(main.getByText('The campaign list is off')).toBeVisible();
  await main.getByRole('button', { name: 'Switch on' }).click();
  await expect(main.getByText('Nobody matches these filters.')).toBeVisible();

  // the administrator is an adult: the consent is offered, separate and unticked
  await page.goto('/donate');
  const consent = main.getByRole('region', { name: 'Fundraising campaigns' });
  const box = consent.getByRole('checkbox', {
    name: 'I agree to be contacted about fundraising campaigns',
  });
  await expect(box).not.toBeChecked();
  await box.click();
  await consent.getByRole('button', { name: 'Save' }).click();
  await expect(consent.getByRole('button', { name: 'Withdraw consent' })).toBeVisible();

  await page.goto('/donate/campaigns');
  await expect(main.getByRole('heading', { name: '1 person' })).toBeVisible();
  const download = page.waitForEvent('download');
  await main.getByRole('button', { name: 'Download CSV' }).click();
  expect((await download).suggestedFilename()).toMatch(
    /^donation-campaigns-\d{4}-\d{2}-\d{2}\.csv$/,
  );
  await noHorizontalScroll(page);
  expect(problems).toEqual([]);
});

test('a member cannot open the campaign list', async ({ page }) => {
  await signIn(page, MEMBER);
  await page.goto('/donate/campaigns');
  await expect(page.getByText(DENIED)).toBeVisible();
});
