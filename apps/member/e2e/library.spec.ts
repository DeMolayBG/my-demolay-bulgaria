import { expect, test, type Page } from '@playwright/test';

/**
 * M2g.5: a member sends a file to the library for review; the Chairman (`advisor.demo`) finds it in
 * the review queue, rejects one with a reason and approves another; the member reads the outcome in
 * My submissions. The mock database lives in the tab's session storage, so it survives signing out.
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

async function signIn(page: Page, username: string, password: string) {
  await page.goto('/login');
  await page.getByLabel('Username').fill(username);
  await page.getByRole('textbox', { name: 'Password' }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/$/);
}

async function signOut(page: Page) {
  await page.goto('/more');
  await page.getByRole('main').getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);
}

async function submit(page: Page, title: string) {
  await page.getByRole('button', { name: 'Add to the library' }).click();
  const dialog = page.getByRole('dialog', { name: 'Send a file to the library' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('File', { exact: true }).setInputFiles({
    name: `${title}.txt`,
    mimeType: 'text/plain',
    buffer: Buffer.from('Fictional content for the library review flow.'),
  });
  await dialog.getByLabel('Title', { exact: true }).fill(title);
  await dialog.getByRole('button', { name: 'Send for review' }).click();
  await expect(page.getByText('Sent. Your file is waiting for review.').first()).toBeVisible();
  await expect(dialog).toHaveCount(0);
}

test('a member submits, the Chairman rejects one and approves another', async ({ page }) => {
  const problems = collectConsoleProblems(page);

  await signIn(page, 'member.demo', 'Demo!Member2026');
  await page.goto('/resources');
  await submit(page, 'Fictional rota');
  await submit(page, 'Fictional draft');
  await page.getByRole('radio', { name: 'My submissions' }).click();
  await expect(page.getByText('Fictional rota')).toBeVisible();
  await expect(page.getByText('Waiting for review').first()).toBeVisible();
  await signOut(page);

  await signIn(page, 'advisor.demo', 'Demo!Advisor2026');
  await page.goto('/resources?view=review');
  await expect(page.getByRole('heading', { name: 'Waiting for review' })).toBeVisible();
  const rota = page.getByRole('listitem').filter({ hasText: 'Fictional rota' });
  const draft = page.getByRole('listitem').filter({ hasText: 'Fictional draft' });
  await draft.getByRole('button', { name: 'Reject' }).click();
  const reject = page.getByRole('dialog', { name: 'Reject this file' });
  await reject.getByLabel('Reason', { exact: true }).fill('Please send the final version.');
  await reject.getByRole('button', { name: 'Reject' }).click();
  await expect(page.getByText('Rejected. The sender can read your reason.').first()).toBeVisible();
  await rota.getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByText('Approved. The file is in the library.').first()).toBeVisible();
  await expect(page.getByText('Nothing is waiting for review.')).toBeVisible();
  await signOut(page);

  await signIn(page, 'member.demo', 'Demo!Member2026');
  await page.goto('/resources?view=mine');
  await expect(page.getByText('Reason: Please send the final version.')).toBeVisible();
  await expect(page.getByText('Approved', { exact: true })).toBeVisible();
  await page.getByRole('radio', { name: 'Library' }).click();
  await expect(page.getByText('Fictional rota')).toBeVisible();

  expect(problems).toEqual([]);
});
