import { expect, test, type Locator, type Page } from '@playwright/test';

/**
 * Messages (M2h.6) and the reports queue (M2h.7): the demo member and his Chairman write to each
 * other and report; the administrator reads the report (audited); the Chairman hides and mutes in
 * the own group; a parent's search is limited; Bulgarian and keyboard; no horizontal scroll.
 * The mock database lives in the tab's session storage, so it survives a sign-out within one test.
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
const PARENT = ['parent.demo', 'Demo!Parent2026'] as const;
const ADMIN = ['admin.demo', 'Demo!Admin2026'] as const;

const DIRECT = '/messages?c=conv-direct-member-advisor';
const SOFIA_GROUP = '/messages?c=conv-group-ch-1';

test('the member and the Chairman exchange messages; the report reaches the administrator', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);
  await signIn(page, ...MEMBER);
  await page.goto(DIRECT);
  const thread = page.getByRole('region', { name: 'Hristo Dimitrov' });
  await thread.getByRole('textbox', { name: 'Your message' }).fill('Ще дойда в четвъртък.');
  await thread.getByRole('button', { name: 'Send' }).click();
  await expect(thread.getByText('Ще дойда в четвъртък.')).toBeVisible();

  await thread.getByRole('button', { name: /Report the conversation/ }).click();
  const report = page.getByRole('dialog', { name: 'Report this conversation' });
  await chooseOption(page, report, /Reason/, 'Something else');
  await report.getByRole('button', { name: 'Report' }).click();
  await expect(thread.getByText(/Reported. Thank you./)).toBeVisible();
  await signOut(page);

  await signIn(page, ...ADVISOR);
  await page.goto(DIRECT);
  const advisorThread = page.getByRole('region', { name: 'Martin Georgiev' });
  await expect(advisorThread.getByText('Ще дойда в четвъртък.')).toBeVisible();
  await expect(
    advisorThread.getByRole('button', { name: /Report the conversation/ }),
  ).toBeVisible();
  await expect(advisorThread.getByText(/Reported. Thank you./)).toHaveCount(0);
  await signOut(page);

  await signIn(page, ...ADMIN);
  await page.goto('/admin/reports');
  const list = page.getByRole('list', { name: 'Reports' });
  await expect(list.getByText('Ще дойда в четвъртък.')).toHaveCount(0);
  await list.getByRole('button', { name: /Private conversation/ }).click();
  const drawer = page.getByRole('dialog', { name: 'Report' });
  await expect(drawer.getByText('Ще дойда в четвъртък.')).toHaveCount(0);
  await drawer.getByRole('button', { name: 'Read the conversation' }).click();
  await expect(drawer.getByText('Ще дойда в четвъртък.')).toBeVisible();
  expect(problems).toEqual([]);
});

test('the Chairman hides a message and mutes a member in the own group', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  await signIn(page, ...ADVISOR);
  await page.goto(SOFIA_GROUP);
  const thread = page.getByRole('region', { name: /Chapter: Sveta Sofia/ });
  await thread
    .getByRole('button', { name: 'Actions for the message from Martin Georgiev' })
    .click();
  await page.getByRole('menuitem', { name: 'Hide' }).click();
  const hide = page.getByRole('dialog', { name: 'Hide this message' });
  await chooseOption(page, hide, /Reason/, 'Spam or advertising');
  await hide.getByRole('button', { name: 'Hide' }).click();
  await expect(page.getByText('Message hidden.')).toBeVisible();

  await thread.getByRole('button', { name: 'Who is here' }).click();
  const drawer = page.getByRole('dialog', { name: 'Who is here' });
  await drawer.getByRole('button', { name: 'Mute Martin Georgiev' }).click();
  const mute = page.getByRole('dialog', { name: 'Mute Martin Georgiev' });
  await chooseOption(page, mute, /For how long/, '1 hour');
  await chooseOption(page, mute, /Reason/, 'Spam or advertising');
  await mute.getByRole('button', { name: 'Mute' }).click();
  await expect(drawer.getByText(/Muted until/)).toBeVisible();
  await page.keyboard.press('Escape');
  await signOut(page);

  await signIn(page, ...MEMBER);
  await page.goto(SOFIA_GROUP);
  const memberThread = page.getByRole('region', { name: /Chapter: Sveta Sofia/ });
  await expect(memberThread.getByText(/muted you in this group until/).first()).toBeVisible();
  await expect(memberThread.getByRole('textbox', { name: 'Your message' })).toBeDisabled();
  await expect(memberThread.getByRole('menuitem', { name: 'Hide' })).toHaveCount(0);
  expect(problems).toEqual([]);
});

test('a parent accepts the notice by keyboard and may write only to the chapter advisors', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);
  await signIn(page, ...PARENT);
  await page.goto('/messages');
  const notice = page.getByRole('dialog', { name: 'Safe messaging' });
  await expect(notice).toBeVisible();
  const accept = notice.getByRole('button', { name: 'I understand' });
  for (let i = 0; i < 6 && !(await accept.evaluate((el) => el === document.activeElement)); i++) {
    await page.keyboard.press('Tab');
  }
  await expect(accept).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(notice).toBeHidden();
  await expect(page.getByRole('radio', { name: 'Groups' })).toHaveCount(0);

  await page.getByRole('button', { name: 'New message' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'New message' });
  await dialog.getByRole('searchbox', { name: 'Name' }).fill('Martin');
  await expect(dialog.getByText(/Nobody found/)).toBeVisible();
  await dialog.getByRole('searchbox', { name: 'Name' }).fill('Hristo');
  await dialog.getByRole('button', { name: 'Write to Hristo Dimitrov' }).click();
  await expect(page.getByRole('heading', { name: 'Hristo Dimitrov' })).toBeVisible();
  expect(problems).toEqual([]);
});

test('Bulgarian and narrow screens keep the composer visible without horizontal scroll', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);
  await signIn(page, ...MEMBER);
  await page.goto('/more');
  await page
    .getByRole('radio', { name: /Български/ })
    .first()
    .click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'bg');
  await page.goto(DIRECT);
  await expect(page.getByRole('heading', { level: 1, name: 'Съобщения' })).toBeVisible();
  for (const width of [390, 360, 320]) {
    await page.setViewportSize({ width, height: 700 });
    await expect(page.getByRole('textbox', { name: 'Твоето съобщение' })).toBeInViewport();
    await expectNoHorizontalScroll(page);
  }
  await page.getByRole('button', { name: 'Обратно към разговорите' }).click();
  await expect(page.getByRole('list', { name: 'Разговори' })).toBeVisible();
  await expectNoHorizontalScroll(page);
  expect(problems).toEqual([]);
});
