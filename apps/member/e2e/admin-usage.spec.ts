import { expect, test, type Page } from '@playwright/test';

/**
 * M2g.4: usage dashboards at /admin/usage as the system administrator (`admin.demo`): the period,
 * the views, the per-person drawer by keyboard (focus returns on Escape), the Bulgarian toggle,
 * reflow at 390 and 320 px, and the denial of a chapter chairman and a member.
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

async function noHorizontalScroll(page: Page) {
  const size = page.viewportSize();
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: size?.height ?? 844 });
    const fits = await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    );
    expect(fits, `no horizontal scroll at ${width}px`).toBe(true);
  }
  await page.setViewportSize(size ?? { width: 390, height: 844 });
}

test('the administrator changes the period, switches views and opens a person by keyboard', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);
  await signIn(page, 'admin.demo', 'Demo!Admin2026');
  await page.goto('/admin/usage');

  await expect(page.getByRole('heading', { level: 2, name: 'Usage' })).toBeVisible();
  await expect(page.getByText(/kept 12 months, then only totals remain/)).toBeVisible();
  await page.getByRole('radio', { name: '7 days' }).click();
  await expect(page).toHaveURL(/from=\d{4}-\d{2}-\d{2}&to=/);

  await page.getByRole('radio', { name: 'Cities' }).click();
  await expect(page).toHaveURL(/view=cities/);
  await expect(page.getByRole('status').filter({ hasText: /rows?$/ })).toBeAttached();
  await noHorizontalScroll(page);

  await page.getByRole('radio', { name: 'Per person' }).click();
  await page.getByLabel('Search by name').fill('Martin');
  const first = page.getByRole('list', { name: 'Matching people' }).getByRole('button').first();
  await expect(first).toBeVisible();
  await first.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/user=/);
  const drawer = page.getByRole('dialog');
  await expect(drawer.getByText('Opening this view is recorded in the audit log.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await expect(first).toBeFocused();

  await page.goto('/admin/usage?view=where');
  await expect(page.getByRole('heading', { name: 'Recent sign-ins' })).toBeVisible();

  await page.evaluate(() => window.sessionStorage.setItem('mdb.lang', 'bg'));
  await page.reload();
  await expect(page.getByText(/пазят 12 месеца/)).toBeVisible();
  expect(problems).toEqual([]);
});

for (const [username, password] of [
  ['advisor.demo', 'Demo!Advisor2026'],
  ['member.demo', 'Demo!Member2026'],
] as const) {
  test(`${username} is denied`, async ({ page }) => {
    await signIn(page, username, password);
    await page.goto('/admin/usage');
    await expect(page.getByText(/kept 12 months/)).toHaveCount(0);
    await expect(page.getByRole('heading', { name: /access/i }).first()).toBeVisible();
  });
}
