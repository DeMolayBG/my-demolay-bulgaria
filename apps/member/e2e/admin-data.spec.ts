import { expect, test, type Page } from './fixtures';

/**
 * The system administrators' read-only data screen at /admin/data (owner 2027-01-02): the tab, the
 * table picker and filters, an export that holds minors' data (named in the confirmation), and the
 * personas that are denied. Every test starts from the seeded store.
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

const COUNT = /^\d+ rows?/;

test('admin: browses a table, filters it and exports it with the minors confirmation', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);
  await signIn(page, 'admin.demo', 'Demo!Admin2026');
  await page.goto('/admin');
  await page.getByRole('link', { name: 'Data', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/data/);
  await expect(page.getByRole('status').filter({ hasText: COUNT })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open the audit log' })).toBeVisible();

  await page.getByRole('combobox', { name: 'Table' }).click();
  await page.getByRole('option', { name: 'Accounts' }).click();
  await expect(page).toHaveURL(/table=members/);
  await page.getByRole('combobox', { name: 'Status' }).click();
  await page.getByRole('option', { name: 'Active' }).click();
  await expect(page).toHaveURL(/status=active/);
  await expect(page.getByRole('status').filter({ hasText: /concern minors/ })).toBeVisible();

  await page.getByRole('button', { name: 'Export CSV' }).click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog.getByText(/holds data of minors/)).toBeVisible();
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Export, including minors' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^demolay-members-\d{4}-\d{2}-\d{2}\.csv$/);
  const stream = await file.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString('utf8');
  expect(text.startsWith('\uFEFF')).toBe(true);
  expect(text.split('\r\n')[0]).toContain('Username');
  await expect(dialog).toBeHidden();

  await page.goto('/admin/audit');
  await expect(page.getByText('Exported a data table').first()).toBeVisible();
  expect(problems).toEqual([]);
});

for (const who of [
  ['national.officer.demo', 'Demo!National2026'],
  ['advisor.demo', 'Demo!Advisor2026'],
] as const) {
  test(`${who[0]} is denied at /admin/data and has no Data tab`, async ({ page }) => {
    await signIn(page, who[0], who[1]);
    await page.goto('/admin/data');
    await expect(page.getByRole('heading', { name: /have access/ })).toBeVisible();
    await page.goto('/admin');
    await expect(page.getByRole('link', { name: 'Data', exact: true })).toHaveCount(0);
  });
}
