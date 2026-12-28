import { expect, test, type Locator, type Page } from '@playwright/test';

/**
 * The reports queue (M2h.7): the administrator opens a report, reads the conversation on request
 * and closes it; everyone else is kept out. Bulgarian; no horizontal scroll at 320 px.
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

async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

async function chooseOption(page: Page, scope: Locator, label: RegExp, option: string) {
  await scope.getByRole('combobox', { name: label }).click();
  await page.getByRole('option', { name: option }).click();
}

const MEMBER = ['member.demo', 'Demo!Member2026'] as const;
const ADVISOR = ['advisor.demo', 'Demo!Advisor2026'] as const;
const ADMIN = ['admin.demo', 'Demo!Admin2026'] as const;

test('the administrator reads a reported group conversation and closes the report', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);
  await signIn(page, ...ADMIN);
  await page.goto('/admin/reports');
  const list = page.getByRole('list', { name: 'Reports' });
  await list.getByRole('button', { name: /Chapter group: Sveta Sofia/ }).click();
  const drawer = page.getByRole('dialog', { name: 'Report' });
  await expect(drawer.getByText('This reading is recorded in the audit log.')).toBeVisible();
  await expect(drawer.getByRole('list', { name: 'Messages' })).toHaveCount(0);
  await drawer.getByRole('button', { name: 'Read the conversation' }).click();
  await expect(drawer.getByRole('list', { name: 'Messages' })).toBeVisible();

  await drawer.getByRole('button', { name: 'Close the report' }).click();
  const close = page.getByRole('dialog', { name: 'Close the report' });
  await chooseOption(page, close, /Outcome/, 'No action needed');
  await close.getByRole('button', { name: 'Close the report' }).click();
  await expect(page.getByText('Report closed.')).toBeVisible();
  await drawer.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/reports$/);
  await expect(page.getByText('No reports')).toBeVisible();

  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('/admin/reports?status=closed');
  await expect(page.getByRole('list', { name: 'Reports' })).toBeVisible();
  await expectNoHorizontalScroll(page);
  expect(problems).toEqual([]);
});

test('members and the Chairman are kept out of the queue', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  for (const [username, password] of [MEMBER, ADVISOR]) {
    await signIn(page, username, password);
    await page.goto('/admin/reports');
    await expect(page.getByRole('list', { name: 'Reports' })).toHaveCount(0);
    await signOut(page);
  }
  expect(problems).toEqual([]);
});

test('the queue in Bulgarian', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  await signIn(page, ...ADMIN);
  await page.goto('/more');
  await page
    .getByRole('radio', { name: /Български/ })
    .first()
    .click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'bg');
  await page.goto('/admin/reports');
  await expect(page.getByRole('heading', { level: 2, name: 'Сигнали' })).toBeVisible();
  await expect(page.getByText(/Група на обител/)).toBeVisible();
  await expectNoHorizontalScroll(page);
  expect(problems).toEqual([]);
});
