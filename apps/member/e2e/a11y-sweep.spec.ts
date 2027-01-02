import AxeBuilder from '@axe-core/playwright';

import {
  ADMIN,
  CHAIRMAN,
  collectConsoleProblems,
  COORDINATOR,
  MEMBER,
  PARENT,
  signIn,
  signOut,
} from './duesHelpers';
import { expect, test, type Locator, type Page } from './fixtures';

/**
 * Accessibility sweep (2027-01-01) of the M2d screens (claim, welcome, people, waves, minors) and
 * the newer member screens (donations, receipts, points, the obligatory day ideas, parents' post
 * comments): axe with the WCAG 2.x A and AA rules plus Label in Name (2.5.3, off in axe by default),
 * a single main heading, no horizontal scroll at 390 and 320 px, and keyboard-only paths through
 * the dialogs these screens open (focus visible, Tab kept inside, Escape closes, focus returns).
 * Desktop and mobile projects; a few checks run in Bulgarian, the default language.
 */

// Dialogs animate in; axe measures contrast mid-fade without this.
test.use({ contextOptions: { reducedMotion: 'reduce' } });

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const CLAIM_PASSWORD = 'Test!Claim2026';
const OFFICER = ['officer.demo', 'Demo!Officer2026'] as const;

async function axeViolations(page: Page, include?: string) {
  // options() replaces the whole options object, so it comes before withTags().
  let builder = new AxeBuilder({ page })
    .options({ rules: { 'label-content-name-mismatch': { enabled: true } } })
    .withTags(WCAG_TAGS);
  if (include) builder = builder.include(include);
  const { violations } = await builder.analyze();
  return violations.map(
    (v) =>
      `${v.id}: ${v.help} — ${v.nodes
        .slice(0, 4)
        .map((n) => n.target.join(' '))
        .join(' | ')}`,
  );
}

async function overflowAt(page: Page, list: readonly number[] = [390, 320]) {
  const size = page.viewportSize() ?? { width: 390, height: 844 };
  const overflow: string[] = [];
  for (const width of list) {
    await page.setViewportSize({ width, height: size.height });
    // Let the layout settle after the resize (the sidebar and the tables switch at breakpoints).
    await page.waitForTimeout(250);
    const extra = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    if (extra > 0) overflow.push(`${width}px: ${extra}px too wide`);
  }
  await page.setViewportSize(size);
  return overflow;
}

/** axe, one h1 and reflow for the page as it stands. */
async function check(page: Page) {
  await page.waitForLoadState('networkidle');
  expect(await axeViolations(page), `axe on ${page.url()}`).toEqual([]);
  await expect(page.getByRole('heading', { level: 1 }), `one h1 on ${page.url()}`).toHaveCount(1);
  expect(await overflowAt(page), `reflow on ${page.url()}`).toEqual([]);
}

/** axe inside an open dialog or drawer, and reflow with it open. */
async function checkOverlay(page: Page) {
  await page.waitForTimeout(400);
  expect(await axeViolations(page, '[role="dialog"], [role="alertdialog"]')).toEqual([]);
  expect(await overflowAt(page)).toEqual([]);
}

function inBulgarian(page: Page) {
  return page.addInitScript(() => window.sessionStorage.setItem('mdb.lang', 'bg'));
}

/** The focused element shows a keyboard focus indicator (outline or ring). */
async function expectFocusVisible(page: Page) {
  const shown = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) return 'nothing focused';
    if (!el.matches(':focus-visible')) return `${el.outerHTML.slice(0, 80)} not :focus-visible`;
    const style = getComputedStyle(el);
    const outline = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0;
    const ring = style.boxShadow !== 'none';
    return outline || ring ? 'ok' : `${el.outerHTML.slice(0, 80)} has no focus indicator`;
  });
  expect(shown).toBe('ok');
}

/** Gives the control keyboard focus (so :focus-visible applies) and checks the indicator. */
async function keyboardFocus(page: Page, control: Locator) {
  await control.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(control).toBeFocused();
  await expectFocusVisible(page);
}

const focusIsInside = (overlay: Locator) =>
  overlay.evaluate((element) => element.contains(document.activeElement));

/**
 * Opens the overlay from the opener with Enter, keeps Tab and Shift+Tab inside it, closes it with
 * Escape and expects focus back on the opener.
 */
async function dialogByKeyboard(page: Page, opener: Locator, overlay: Locator, presses = 12) {
  await keyboardFocus(page, opener);
  await page.keyboard.press('Enter');
  await expect(overlay).toBeVisible();
  await expect.poll(() => focusIsInside(overlay)).toBe(true);
  for (let i = 0; i < presses; i++) {
    await page.keyboard.press(i % 4 === 3 ? 'Shift+Tab' : 'Tab');
    expect(await focusIsInside(overlay), `focus stays in the dialog after ${i + 1} presses`).toBe(
      true,
    );
  }
  // The phone project emulates touch, where Chromium may not match :focus-visible after the
  // trap moves focus; the indicator is checked on the opener there and on everything on desktop.
  if (!page.viewportSize() || page.viewportSize()!.width > 500) await expectFocusVisible(page);
  await page.keyboard.press('Escape');
  await expect(overlay).toBeHidden();
  await expect(opener).toBeFocused();
}

/** Tab from where focus is until the control has it (checking each stop shows focus), then Enter. */
async function tabTo(page: Page, control: Locator, max = 25) {
  for (let presses = 0; presses < max; presses++) {
    if (await control.evaluate((node) => node === document.activeElement)) break;
    await page.keyboard.press('Tab');
    await expectFocusVisible(page);
  }
  await expect(control).toBeFocused();
}

/**
 * Points are off by default: the system administrator switches them on for the Sofia chapter, then
 * the Scribe opens the officers' console.
 */
async function pointsOnAsScribe(page: Page) {
  await signIn(page, ADMIN);
  await page.goto('/admin/chapters');
  await page.getByRole('switch', { name: "Brothers' points are on" }).click();
  await expect(page.getByText("Brothers' points are on.")).toBeVisible();
  await signOut(page);
  await signIn(page, OFFICER);
  await page.goto('/chapter/points/manage');
  await expect(page.getByText('You act as: Scribe')).toBeVisible();
}

/** The Scribe records 10 points for Martin Georgiev (member.demo) from the console. */
async function recordActivity(page: Page) {
  const form = page.locator('section', {
    has: page.getByRole('heading', { name: 'Record an activity' }),
  });
  await form.getByLabel('Brother', { exact: true }).selectOption({ label: 'Martin Georgiev' });
  await form
    .getByLabel('Activity', { exact: true })
    .selectOption({ label: 'Logistics help (preparing the hall, materials) (10)' });
  await form.getByLabel('Reason', { exact: true }).fill('Prepared the hall for the ceremony');
  await form.getByRole('button', { name: 'Record' }).click();
  await expect(page.getByText('Points recorded.')).toBeVisible();
}

async function checkManageTab(page: Page, tab: string) {
  await page.goto(`/chapter/points/manage?tab=${tab}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await check(page);
}

test.describe('M2d screens', () => {
  test('the claim flow, keyboard only, with axe at each step', async ({ page }) => {
    const problems = collectConsoleProblems(page);
    await page.goto('/invite/c1a10000000000000000000000000001');
    const next = page.getByRole('button', { name: 'Continue' });
    await expect(next).toBeVisible();
    await check(page);
    await tabTo(page, next);
    await page.keyboard.press('Enter');

    const phone = page.getByLabel('Phone');
    await expect(phone).toBeVisible();
    await check(page);
    await tabTo(page, phone);
    await page.keyboard.type('+359 888 000 444');
    await tabTo(page, page.getByRole('textbox', { name: 'Password', exact: true }));
    await page.keyboard.type(CLAIM_PASSWORD);
    await tabTo(page, page.getByRole('textbox', { name: 'Confirm password' }));
    await page.keyboard.type(CLAIM_PASSWORD);
    await tabTo(page, page.getByRole('button', { name: 'Continue' }));
    await page.keyboard.press('Enter');

    const terms = page.getByRole('checkbox', { name: /terms of use/ });
    await expect(terms).toBeVisible();
    await check(page);
    await tabTo(page, terms);
    await page.keyboard.press('Space');
    await tabTo(page, page.getByRole('checkbox', { name: /privacy notice/ }));
    await page.keyboard.press('Space');
    await tabTo(page, page.getByRole('button', { name: 'Create account' }));
    await page.keyboard.press('Enter');
    await expect(page.getByText('Simulated codes')).toBeVisible();
    await check(page);
    expect(problems).toEqual([]);
  });

  test('the welcome wizard steps', async ({ page }) => {
    await page.goto('/invite/c1a10000000000000000000000000001');
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByLabel('Phone').fill('+359 888 000 444');
    await page.getByRole('textbox', { name: 'Password', exact: true }).fill(CLAIM_PASSWORD);
    await page.getByRole('textbox', { name: 'Confirm password' }).fill(CLAIM_PASSWORD);
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('checkbox', { name: /terms of use/ }).check();
    await page.getByRole('checkbox', { name: /privacy notice/ }).check();
    await page.getByRole('button', { name: 'Create account' }).click();
    const notice = page.getByText('Simulated codes').locator('..').locator('..');
    const codes = await notice.getByText(/^\d{6}$/).allTextContents();
    await page.getByLabel(/^Code sent to [a-z]/).fill(codes[0] ?? '');
    await page.getByRole('button', { name: 'Confirm' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

    await page.goto('/welcome');
    const step = page.locator('#welcome-step-heading');
    await expect(step).toHaveText('Is your data correct?');
    await check(page);
    await page.getByRole('button', { name: 'Yes, this is correct' }).click();
    await expect(step).toHaveText('Add a profile photo');
    await check(page);
    await page.getByRole('button', { name: 'Skip for now' }).click();
    await expect(step).toHaveText('Tell us about yourself');
    await check(page);
  });

  test('the people registry and its drawer', async ({ page }) => {
    await signIn(page, ADMIN);
    await page.goto('/admin/people');
    await expect(page.getByRole('heading', { level: 2, name: 'People' })).toBeVisible();
    await check(page);
    await page
      .getByRole('button', { name: /\S/ })
      .filter({ has: page.locator('.font-medium') })
      .first()
      .click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await checkOverlay(page);
  });

  test('the rollout waves and the open dialog', async ({ page }) => {
    await signIn(page, ADMIN);
    await page.goto('/admin/waves?wave=2');
    await expect(page.getByRole('heading', { name: 'Preview of wave 2' })).toBeVisible();
    await check(page);
    await page.getByRole('button', { name: 'Open wave 2' }).click();
    await expect(page.getByRole('alertdialog')).toBeVisible();
    await checkOverlay(page);
  });

  test('the minors review queue', async ({ page }) => {
    await signIn(page, ADMIN);
    await page.goto('/verification?view=minors');
    await expect(page.getByRole('heading', { level: 2, name: 'Minors and parents' })).toBeVisible();
    await check(page);
  });

  test('the parent consent step of the wizard, in Bulgarian', async ({ page }) => {
    await inBulgarian(page);
    await page.goto('/login');
    await page.getByLabel('Потребителско име').fill(PARENT[0]);
    await page.getByRole('textbox', { name: 'Парола' }).fill(PARENT[1]);
    await page.getByRole('button', { name: 'Вход', exact: true }).click();
    await expect(page).toHaveURL(/\/$/);
    await page.goto('/welcome?step=parent-consent');
    await expect(page.locator('#welcome-step-heading')).toBeVisible();
    await check(page);
  });

  test('a denied Administration section has one main heading', async ({ page }) => {
    await signIn(page, CHAIRMAN);
    await page.goto('/admin/sync');
    await expect(
      page.getByRole('heading', { level: 2, name: "You don't have access to this page" }),
    ).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Administration');
    await check(page);
  });
});

test.describe('newer screens', () => {
  test('donations: the page, the receipt and the stop dialog by keyboard', async ({ page }) => {
    const problems = collectConsoleProblems(page);
    await signIn(page, PARENT);
    await page.goto('/donate');
    const main = page.getByRole('main');
    await expect(main.getByText(/^€10\.00 every month since /)).toBeVisible();
    await check(page);
    await dialogByKeyboard(
      page,
      main.getByRole('button', { name: 'Stop the monthly donation' }),
      page.getByRole('alertdialog'),
    );

    await main
      .getByRole('link', { name: /^Receipt DM-D-/ })
      .first()
      .click();
    await expect(page.getByRole('heading', { name: 'Donation receipt', level: 2 })).toBeVisible();
    await check(page);
    expect(problems).toEqual([]);
  });

  test('donations: the totals, the transfer dialog by keyboard and the campaign list', async ({
    page,
  }) => {
    const problems = collectConsoleProblems(page);
    await signIn(page, ADMIN);
    await page.goto('/donate/report');
    const main = page.getByRole('main');
    await expect(
      main.getByRole('table', { name: 'Named donors, largest total first' }),
    ).toBeVisible();
    await check(page);
    const record = main.getByRole('button', { name: 'Record a bank transfer' });
    const dialog = page.getByRole('dialog', { name: 'Record a bank transfer donation' });
    await record.click();
    await expect(dialog).toBeVisible();
    await checkOverlay(page);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await dialogByKeyboard(page, record, dialog);

    await page.goto('/donate/campaigns');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await check(page);
    expect(problems).toEqual([]);
  });

  // The points screens were one test until 2027-01-02: three sign-ins and nine full checks (axe,
  // networkidle, two reflow widths each) came to about 30 s on a loaded CI runner, so it timed out
  // on the last page. Each test below switches points on and records its own activity (the mock
  // store is per test), so the split checks the same pages with the same data.
  test('points: the console, recording an activity, the proposals and close tabs', async ({
    page,
  }) => {
    const problems = collectConsoleProblems(page);
    await pointsOnAsScribe(page);
    await check(page);
    await recordActivity(page);
    for (const tab of ['proposals', 'close']) await checkManageTab(page, tab);
    expect(problems).toEqual([]);
  });

  test('points: the inactive and plan tabs', async ({ page }) => {
    const problems = collectConsoleProblems(page);
    await pointsOnAsScribe(page);
    await recordActivity(page);
    for (const tab of ['inactive', 'plan']) await checkManageTab(page, tab);
    expect(problems).toEqual([]);
  });

  test("points: the chapter list, a brother's page and the reverse dialog by keyboard", async ({
    page,
  }) => {
    const problems = collectConsoleProblems(page);
    await pointsOnAsScribe(page);
    await recordActivity(page);
    await page.goto('/chapter/points');
    await expect(page.getByText('Chapter total: 10')).toBeVisible();
    await check(page);
    await page.getByRole('link', { name: 'Martin Georgiev' }).first().click();
    await expect(page).toHaveURL(/\/points\//);
    await check(page);
    await dialogByKeyboard(
      page,
      page.getByRole('button', { name: /^Reverse/ }).first(),
      page.getByRole('dialog').or(page.getByRole('alertdialog')),
      6,
    );
    expect(problems).toEqual([]);
  });

  test('points: my points as the brother', async ({ page }) => {
    const problems = collectConsoleProblems(page);
    await pointsOnAsScribe(page);
    await recordActivity(page);
    await signOut(page);
    await signIn(page, MEMBER);
    await page.goto('/points');
    await expect(page.getByRole('heading', { name: 'My points' })).toBeVisible();
    await expect(page.getByText('Prepared the hall for the ceremony').first()).toBeVisible();
    await check(page);
    expect(problems).toEqual([]);
  });

  test('the obligatory day dialog with ideas', async ({ page }) => {
    await signIn(page, COORDINATOR);
    await page.goto('/events');
    const toggle = page.getByRole('button', { name: /^The seven obligatory days$/ });
    if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click();
    await page.getByRole('button', { name: 'Day of Comfort' }).click();
    const dialog = page.getByRole('dialog', { name: 'Day of Comfort' });
    await expect(dialog.getByText('1 idea to review')).toBeVisible();
    await checkOverlay(page);
    await dialog.getByRole('button', { name: 'Approve' }).click();
    await expect(dialog.getByLabel('Wording (English)')).toBeVisible();
    await checkOverlay(page);
  });

  test("comments on a parents' post, by keyboard", async ({ page }) => {
    const problems = collectConsoleProblems(page);
    await signIn(page, MEMBER);
    await page.goto('/parents?post=pp-1');
    await expect(page.getByRole('heading', { name: 'Comments' })).toBeVisible();
    await check(page);
    const box = page.getByLabel('Your comment');
    await keyboardFocus(page, box);
    await page.keyboard.type('A fictional reply from a member.');
    await tabTo(page, page.getByRole('button', { name: 'Post comment' }), 5);
    await page.keyboard.press('Enter');
    await expect(page.getByText('A fictional reply from a member.')).toBeVisible();
    await check(page);
    expect(problems).toEqual([]);
  });
});
