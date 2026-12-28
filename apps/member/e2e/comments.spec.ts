import { ENGLISH_INIT_SCRIPT, expect, test, type Page } from './fixtures';

/**
 * Comments on news posts (M2h.8): a member comments by keyboard, the Chairman hides a comment with a
 * reason, a treasurer has no hide control, a parent comments in Bulgarian, no horizontal scroll.
 * Comments on parents' posts wait for M2g.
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
const ADVISOR = ['advisor.demo', 'Demo!Advisor2026'] as const;
const TREASURER = ['treasurer.demo', 'Demo!Treasurer2026'] as const;
const PARENT = ['parent.demo', 'Demo!Parent2026'] as const;
const HIKE = '/news/ann-ch1-vitosha-hike';

test('a member posts a comment by keyboard', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  await signIn(page, ...MEMBER);
  await page.goto(HIKE);
  const section = page.getByRole('region', { name: 'Comments' });
  await expect(section.getByRole('article')).toHaveCount(3);
  await expect(section.getByText('Hidden by a moderator')).toBeVisible();
  const box = section.getByRole('textbox', { name: 'Your comment' });
  await box.focus();
  await page.keyboard.type('Count me in for Saturday.');
  await page.keyboard.press('Tab');
  await expect(section.getByRole('button', { name: 'Post comment' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(section.getByText('Count me in for Saturday.')).toBeVisible();
  await expect(section.getByRole('article')).toHaveCount(4);
  expect(problems).toEqual([]);
});

test('the Chairman hides a comment with a reason; a treasurer has no hide control', async ({
  page,
  browser,
}) => {
  await signIn(page, ...ADVISOR);
  await page.goto(HIKE);
  const section = page.getByRole('region', { name: 'Comments' });
  await section.getByRole('button', { name: 'Actions for the comment by Martin Georgiev' }).click();
  await page.getByRole('menuitem', { name: 'Hide' }).click();
  const dialog = page.getByRole('dialog', { name: 'Hide this comment' });
  await dialog.getByRole('combobox', { name: /Reason/ }).click();
  await page.getByRole('option', { name: 'Spam or off-topic' }).click();
  await dialog.getByRole('button', { name: 'Hide' }).click();
  await expect(dialog).toBeHidden();
  await expect(
    section
      .getByRole('article', { name: 'Comment by Martin Georgiev' })
      .getByText(/Hidden \(Spam or off-topic\)/),
  ).toBeVisible();

  const other = await browser.newPage();
  await other.addInitScript(ENGLISH_INIT_SCRIPT);
  await signIn(other, ...TREASURER);
  await other.goto(HIKE);
  const otherSection = other.getByRole('region', { name: 'Comments' });
  await expect(otherSection.getByRole('article')).toHaveCount(3);
  await expect(otherSection.getByRole('button', { name: /Actions for the comment/ })).toHaveCount(
    0,
  );
  await other.close();
});

test('a parent comments in Bulgarian at 320 px without horizontal scroll', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await signIn(page, ...PARENT);
  await page.goto('/more');
  await page
    .getByRole('radio', { name: /Български/ })
    .first()
    .click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'bg');
  await page.goto(HIKE);
  const section = page.getByRole('region', { name: 'Коментари' });
  await section
    .getByRole('textbox', { name: 'Вашият коментар' })
    .fill('Благодарим за организацията.');
  await section.getByRole('button', { name: 'Публикувай коментара' }).click();
  await expect(section.getByText('Благодарим за организацията.')).toBeVisible();
  await expectNoHorizontalScroll(page);
});
