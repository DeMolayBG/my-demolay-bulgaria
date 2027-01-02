import { expect, test, type Page } from './fixtures';

/**
 * Owner decision 2027-01-02: members invited by the national staff may sign up without a DeM ID. The
 * system administrator (`admin.demo`, also a national verifier) opens "DeM ID pending" from
 * Administration › Members and, once the account is approved, adds the ID DeMolay International issued. Fictional data only.
 */

function collectConsoleProblems(page: Page): string[] {
  const problems: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning')
      problems.push(`${message.type()}: ${message.text()}`);
  });
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
  return problems;
}

async function signInAsAdmin(page: Page) {
  await page.goto('/login');
  await page.getByLabel('Username').fill('admin.demo');
  await page.getByRole('textbox', { name: 'Password' }).fill('Demo!Admin2026');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/$/);
}

async function signOut(page: Page) {
  await page.goto('/more');
  await page.getByRole('main').getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);
}

/** The administrator invites a fictional person without a DeM ID; returns the one-time link path. */
async function inviteWithoutDemId(page: Page): Promise<string> {
  await page.goto('/invitations');
  await page.getByRole('button', { name: 'Invite someone' }).click();
  const dialog = page.getByRole('dialog', { name: 'Invite someone to join' });
  await dialog.getByLabel('First name').fill('Nova');
  await dialog.getByLabel('Last name').fill('Nodem');
  await dialog.getByLabel('Email').fill('nova.nodem@example.org');
  await dialog.getByRole('combobox', { name: 'Chapter' }).click();
  await page.getByRole('option', { name: 'Sveta Sofia Chapter' }).click();
  await dialog.getByRole('button', { name: 'Send invitation' }).click();
  const ready = page.getByRole('dialog', { name: 'Invitation ready' });
  const link = (await ready.getByText(/\/invite\/[0-9a-f]+$/).textContent()) ?? '';
  await ready.getByRole('button', { name: 'Done' }).click();
  return link.slice(link.indexOf('/invite/'));
}

/** The invitee signs up from the link and leaves the DeM ID empty. */
async function signUpWithoutDemId(page: Page, link: string) {
  await page.goto(link);
  const demId = page.getByLabel('DeM ID');
  await expect(demId).toBeVisible();
  await expect(page.getByText(/if you don't have a DeM ID yet, leave this empty/)).toBeVisible();
  await page.getByLabel('First name').fill('Nova');
  await page.getByLabel('Last name').fill('Nodem');
  await page.getByLabel(/Date of birth/).fill('2000-03-03');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Phone').fill('+359 888 000 444');
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill('Test!Nodem2027');
  await page.getByRole('textbox', { name: 'Confirm password' }).fill('Test!Nodem2027');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('checkbox', { name: /terms of use/ }).check();
  await page.getByRole('checkbox', { name: /privacy notice/ }).check();
  await page.getByRole('button', { name: 'Create account' }).click();
  const notice = page.getByText('Simulated codes').locator('..').locator('..');
  const codes = await notice.getByText(/^\d{6}$/).allTextContents();
  await page.getByLabel(/^Code sent to [a-z]/).fill(codes[0] ?? '');
  if (codes[1]) await page.getByLabel(/^Code sent to \+359/).fill(codes[1]);
  await page.getByRole('button', { name: 'Confirm' }).click();
}

test('a person invited by the national staff signs up without a DeM ID; the ID is added later', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);
  await signInAsAdmin(page);
  const link = await inviteWithoutDemId(page);
  await signOut(page);
  await signUpWithoutDemId(page, link);

  await signInAsAdmin(page);
  // The account is approved first: the ID is added only to an active account.
  await page.goto('/verification');
  await page.getByRole('button', { name: 'Review Nova Nodem' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Approve' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByText('Nova Nodem approved.')).toBeVisible();

  await page.goto('/admin/members');
  await page.getByRole('link', { name: 'DeM ID pending' }).click();
  await expect(page).toHaveURL(/\/verification\?view=demId/);
  await expect(page.getByRole('radio', { name: 'DeM ID pending' })).toBeChecked();
  await page.getByRole('button', { name: 'Add a DeM ID for Nova Nodem' }).click();
  const dialog = page.getByRole('alertdialog', { name: 'Add DeM ID' });
  await dialog.getByLabel('DeM ID').fill('dem-e2e-0001');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('The DeM ID was added.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add a DeM ID for Nova Nodem' })).toHaveCount(0);

  expect(problems).toEqual([]);
});
