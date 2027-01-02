import { expect, test, type Page } from './fixtures';

/**
 * After navigation the page's heading takes the focus, for screen readers. It is not a control, so it
 * shows no focus ring; links, buttons and fields keep theirs. The sign-in page starts in its first
 * field instead, except on a phone.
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

async function expectQuietHeading(page: Page) {
  const heading = page.locator('main [data-page-heading]');
  await expect(heading).toBeFocused();
  await expect(heading).toHaveCSS('outline-style', 'none');
}

/** Follows a link of the sign-in page by keyboard, where a browser shows the ring of what takes focus. */
async function followLink(page: Page, name: string, url: RegExp) {
  await page.getByRole('link', { name }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(url);
}

test('the sign-in page is ready for typing on a computer', async ({ page }, testInfo) => {
  const problems = collectConsoleProblems(page);
  // Signed out, a member page redirects to the sign-in page.
  for (const route of ['/events', '/login']) {
    await page.goto(route);
    await expect(page).toHaveURL(/\/login/);
    const username = page.getByLabel('Username');
    await expect(username).toBeVisible();
    if (testInfo.project.name === 'mobile') {
      // On a phone the field stays closed, so that the keyboard does not cover the page.
      await expect(username).not.toBeFocused();
      if (route === '/events') await expectQuietHeading(page);
    } else {
      await expect(username).toBeFocused();
      await page.keyboard.type('member.demo');
      await expect(username).toHaveValue('member.demo');
    }
  }
  expect(problems).toEqual([]);
});

test('the headings of the signed-out pages take the focus without a ring', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  await page.goto('/login');
  await followLink(page, 'Forgot password?', /\/forgot-password/);
  await expectQuietHeading(page);

  await page.goto('/login');
  await followLink(page, 'Create an account', /\/signup/);
  await expectQuietHeading(page);

  // The next control reached by keyboard still shows its ring.
  await page.keyboard.press('Tab');
  const focused = page.locator(':focus-visible');
  await expect(focused).toHaveCount(1);
  await expect(focused).not.toHaveAttribute('data-page-heading');
  const ring = await focused.evaluate((element) => {
    const style = getComputedStyle(element);
    return style.outlineStyle !== 'none' || style.boxShadow !== 'none';
  });
  expect(ring).toBe(true);
  expect(problems).toEqual([]);
});
