import { expect, test, type Page } from './fixtures';

/**
 * Role tips after the first sign-in (M2g.10), as a side panel (owner, 2026-12-28): the administrator gets
 * the admin tour, replays it from the profile, and a member gets the short member tour, each card over its
 * own screen. The other specs run with the demo switch `dm.demo.tours=off` (playwright.config.ts); this
 * one starts without it.
 */
test.use({ storageState: { cookies: [], origins: [] } });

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
  // Home, or the first card's screen once the tour opens over it
  await expect(page).not.toHaveURL(/\/login/);
}

/**
 * After the tour (owner follow-ups 2026-12-28): the welcome page, then the install guide. Continue and Done mark them,
 * so neither comes back after a reload.
 */
async function finishIntro(page: Page) {
  const welcome = page.getByRole('dialog', { name: 'Welcome to My DeMolay' });
  await expect(welcome).toBeVisible();
  await welcome.getByRole('button', { name: 'Continue' }).click();
  const install = page.getByRole('dialog', { name: 'Add My DeMolay to your phone' });
  await expect(install).toBeVisible();
  await install.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
}

/** Steps through the tour with Next and returns every card title in order (Next is Done on the last card). */
async function walk(page: Page): Promise<string[]> {
  const dialog = page.getByRole('dialog');
  const titles: string[] = [];
  for (let step = 0; step < 30; step += 1) {
    titles.push((await dialog.getByRole('heading').first().innerText()).trim());
    const next = dialog.getByRole('button', { name: 'Next' });
    if (!(await next.isVisible())) break;
    await next.click();
  }
  return titles;
}

test('the administrator gets the admin tour at first sign-in and can replay it from the profile', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);
  await signIn(page, 'admin.demo', 'Demo!Admin2026');

  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId('tour-progress')).toHaveText(/^1 \/ \d+$/);
  const titles = await walk(page);
  // Admin cards are there; the member set is cut down to two cards so they are not crowded out.
  for (const wanted of [
    'Admin console',
    'Roles and mappings',
    'Audit log',
    'Library uploads',
    'Two-step sign-in',
    'National events',
    'Approve posts',
  ]) {
    expect(titles, wanted).toContain(wanted);
  }
  // The home-screen steps are not a tour card (the install guide shows them).
  expect(titles).not.toContain('Add to your home screen');
  expect(
    titles.filter((title) => ['News', 'Calendar and your own events'].includes(title)),
  ).toHaveLength(2);

  // Done marks the sets seen; the welcome page and the install guide follow. A reload brings none of them back.
  await dialog.getByRole('button', { name: 'Done' }).click();
  await finishIntro(page);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  await expect(page.getByRole('dialog')).toBeHidden();

  // Replay from the profile brings it back at once, over the first card's screen.
  await page.goto('/profile');
  await page.getByRole('button', { name: 'Show the tour again' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('dialog').getByTestId('tour-progress')).toHaveText(/^1 \/ \d+$/);
  await expect(page).toHaveURL(/\/news$/);
  await page.getByRole('dialog').getByRole('button', { name: 'Close the tour' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  expect(problems).toEqual([]);
});

test('a member gets the member tour as a side panel: Next and Back open each screen, Escape marks nothing', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);
  await signIn(page, 'member.demo', 'Demo!Member2026');

  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute('aria-modal', 'false');
  await expect(dialog.getByRole('button', { name: 'Skip' })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Open' })).toHaveCount(0);

  // Each card sits over its own screen, which stays visible behind the panel.
  await expect(page).toHaveURL(/\/news$/);
  await expect(page.getByRole('main').getByRole('heading', { level: 1 }).first()).toBeVisible();
  await dialog.getByRole('button', { name: 'Next' }).click();
  await expect(page).toHaveURL(/\/events$/);
  await expect(page.getByTestId('tour-progress')).toHaveText(/^2 \/ \d+$/);
  await expect(dialog.getByRole('button', { name: 'Next' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Back' }).click();
  await expect(page).toHaveURL(/\/news$/);
  await expect(page.getByTestId('tour-progress')).toHaveText(/^1 \/ \d+$/);

  const titles = await walk(page);
  expect(titles).toEqual([
    'News',
    'Calendar and your own events',
    'Library',
    'Your chapter',
    'Search',
    'Help',
    'Your profile',
  ]);
  await expect(page).toHaveURL(/\/profile$/);

  // Escape closes without marking: the tour is back after a reload.
  await dialog.getByRole('heading').first().focus();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await page.reload();
  await expect(dialog).toBeVisible();

  // Done on the last card marks the tour seen.
  await walk(page);
  await dialog.getByRole('button', { name: 'Done' }).click();
  await finishIntro(page);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  await expect(page.getByRole('dialog')).toBeHidden();
  expect(problems).toEqual([]);
});

test('a message shows above the tour panel, never over its buttons', async ({ page }) => {
  await signIn(page, 'member.demo', 'Demo!Member2026');
  const panel = page.getByRole('dialog');
  await expect(panel).toBeVisible();

  // "Welcome" stays for four seconds after the sign-in, and the panel opens well within them.
  const messages = page.getByRole('region', { name: /^Notifications/ }).getByRole('listitem');
  /** From the lowest message down to the panel: negative while one lies over it, or when none is left. */
  const gap = async () => {
    const top = (await panel.boundingBox())?.y ?? 0;
    const boxes = await Promise.all((await messages.all()).map((m) => m.boundingBox()));
    const bottoms = boxes.flatMap((box) => (box ? [box.y + box.height] : []));
    return bottoms.length ? top - Math.max(...bottoms) : -1;
  };
  await expect.poll(gap).toBeGreaterThan(0);
  await panel.getByRole('button', { name: 'Next' }).click({ timeout: 5_000 });
  await expect(page.getByTestId('tour-progress')).toHaveText(/^2 \/ \d+$/);
});
