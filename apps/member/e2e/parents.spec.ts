import { expect, test, type Page } from './fixtures';

/**
 * M2g.9: the parents' section. A parent writes a post (keyboard only) and sees it waiting; the system
 * administrator approves it from the queue; a member reads it in the feed, has no form and no queue;
 * no horizontal scroll at 390 and 320 px.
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

const title = 'Fictional garden day';

test('a parent posts, the administrator approves, a member reads it', async ({ page }) => {
  const problems = collectConsoleProblems(page);

  await signIn(page, 'parent.demo', 'Demo!Parent2026');
  await page.goto('/parents');
  await page.getByRole('button', { name: 'New post' }).click();
  const dialog = page.getByRole('dialog', { name: 'Write a post' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Title', { exact: true }).fill(title);
  await dialog.getByLabel('Text', { exact: true }).focus();
  await page.keyboard.type('A fictional idea for a garden day with families.');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Send for review' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Sent. Your post is waiting for review.').first()).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await page.getByRole('radio', { name: 'My posts' }).click();
  await expect(page.getByText(title)).toBeVisible();
  await noHorizontalScroll(page);
  await signOut(page);

  await signIn(page, 'admin.demo', 'Demo!Admin2026');
  await page.goto('/parents?view=review');
  const item = page.getByRole('listitem').filter({ hasText: title });
  await item.getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByText('Approved. Everyone can read the post.').first()).toBeVisible();
  await signOut(page);

  await signIn(page, 'member.demo', 'Demo!Member2026');
  await page.goto('/parents');
  await expect(page.getByText(title)).toBeVisible();
  await expect(page.getByRole('button', { name: 'New post' })).toHaveCount(0);
  await expect(page.getByRole('radio', { name: 'To review' })).toHaveCount(0);
  await noHorizontalScroll(page);

  expect(problems).toEqual([]);
});

test('a member comments on a parents’ post; a parent turns off a child’s phone notifications', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);

  await signIn(page, 'member.demo', 'Demo!Member2026');
  await page.goto('/parents');
  await page.getByRole('link', { name: 'Comments on “Car pooling to chapter meetings”' }).click();
  await expect(page).toHaveURL(/\/parents\?post=pp-1$/);
  await expect(page.getByRole('heading', { name: 'Comments' })).toBeVisible();
  await page.getByLabel('Your comment').fill('A fictional reply from a member.');
  await page.getByRole('button', { name: 'Post comment' }).click();
  await expect(page.getByText('A fictional reply from a member.')).toBeVisible();
  await noHorizontalScroll(page);
  await signOut(page);

  await signIn(page, 'parent.demo', 'Demo!Parent2026');
  await page.goto('/parents?view=children');
  await expect(
    page.getByRole('heading', { name: 'Phone notifications for your children' }),
  ).toBeVisible();
  const child = page.getByRole('group', { name: /^Phone notifications for / });
  await child.getByRole('checkbox', { name: 'No phone notifications for Events' }).click();
  await child.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Your change is saved.').first()).toBeVisible();
  await noHorizontalScroll(page);
  await signOut(page);

  await signIn(page, 'member.demo', 'Demo!Member2026');
  await page.goto('/notifications?tab=preferences');
  await expect(
    page.getByText('Your parent turned off phone notifications for: Events.', { exact: false }),
  ).toBeVisible();

  expect(problems).toEqual([]);
});
