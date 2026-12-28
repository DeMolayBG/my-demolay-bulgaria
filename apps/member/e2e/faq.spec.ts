import { expect, test, type Page } from '@playwright/test';

/**
 * The help center (M2h.9): read, search and open answers by keyboard; the administrator edits and
 * reorders; a member has no editor; Bulgarian; no horizontal scroll.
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

async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

const MEMBER = ['member.demo', 'Demo!Member2026'] as const;
const ADMIN = ['admin.demo', 'Demo!Admin2026'] as const;

test('a member reads, searches and opens answers by keyboard; no editor', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  await signIn(page, ...MEMBER);
  await page.goto('/helpdesk');
  const faq = page.getByRole('list', { name: 'Questions and answers' });
  await expect(faq.getByRole('listitem')).toHaveCount(10);
  const first = faq.getByRole('button', { name: 'How do I sign in the first time?' });
  await first.focus();
  await page.keyboard.press('Enter');
  await expect(first).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('link', { name: 'support@example.org' })).toBeVisible();
  await page.keyboard.press('Space');
  await expect(first).toHaveAttribute('aria-expanded', 'false');
  await page.getByRole('searchbox', { name: 'Search the questions' }).fill('password');
  await expect(faq.getByRole('listitem')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Manage the help center' })).toHaveCount(0);
  await page.goto('/helpdesk?view=faq-admin');
  await expect(page.getByRole('list', { name: 'All questions' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Raise a ticket' }).click();
  await expect(page.getByRole('dialog', { name: 'New ticket' })).toBeVisible();
  expect(problems).toEqual([]);
});

test('the administrator reorders and edits a question', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  await signIn(page, ...ADMIN);
  await page.goto('/helpdesk');
  await page.getByRole('button', { name: 'Manage the help center' }).click();
  const list = page.getByRole('list', { name: 'All questions' });
  await list.getByRole('button', { name: /^Move up ?: I forgot my password\.$/ }).click();
  await expect(page.getByText('Order saved.')).toBeVisible();
  await expect(list.getByRole('listitem').first()).toContainText('I forgot my password.');
  await list.getByRole('button', { name: /^Edit ?: My details are wrong\.$/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit the question' });
  await dialog
    .getByRole('textbox', { name: /Question in English/ })
    .fill('My details are not right.');
  await dialog.getByRole('button', { name: 'Save the question' }).click();
  await expect(page.getByText('Question saved.')).toBeVisible();
  await page.getByRole('button', { name: 'Back to the help center' }).click();
  await expect(
    page.getByRole('list', { name: 'Questions and answers' }).getByRole('button').first(),
  ).toHaveText('I forgot my password.');
  await expect(page.getByRole('button', { name: 'My details are not right.' })).toBeVisible();
  expect(problems).toEqual([]);
});

test('the help center in Bulgarian at 320 px', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  await signIn(page, ...MEMBER);
  await page.goto('/more');
  await page
    .getByRole('radio', { name: /Български/ })
    .first()
    .click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'bg');
  await page.goto('/helpdesk');
  await expect(page.getByRole('heading', { name: 'Помощен център' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Забравих паролата си.' })).toBeVisible();
  await expectNoHorizontalScroll(page);
  await page.setViewportSize({ width: 320, height: 700 });
  await expectNoHorizontalScroll(page);
  expect(problems).toEqual([]);
});
