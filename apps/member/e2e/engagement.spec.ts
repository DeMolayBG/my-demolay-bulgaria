import { expect, test, type Page } from '@playwright/test';

/**
 * Engagement (M2j): the Chairman marks a chapter post important, asks for confirmation and adds a
 * poll; a member sees the marker and the home card, confirms and votes; a member brings guests to an
 * event; the phone section shows on the notifications page. Demo data only.
 */

const MEMBER = ['member.demo', 'Demo!Member2026'] as const;
const ADVISOR = ['advisor.demo', 'Demo!Advisor2026'] as const;
const POST = 'ann-ch1-installation';
const TITLE = 'Installation of officers: save the date';

function collectConsoleProblems(page: Page): string[] {
  const problems: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(`${message.type()}: ${message.text()}`);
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

test('an important post with a confirmation and a poll, from the Chairman to a member', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);
  await signIn(page, ...ADVISOR);
  await page.goto(`/content/${POST}/edit`);
  await page.getByRole('switch', { name: /^Important/ }).click();
  await page.getByRole('switch', { name: /Ask readers to confirm/ }).click();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Changes saved.').first()).toBeVisible();
  // On a phone the toast sits over the bottom of the page: wait until it has gone.
  await expect(page.getByText('Changes saved.')).toHaveCount(0, { timeout: 15_000 });

  await page.getByRole('button', { name: 'Add a poll' }).click();
  await page.getByLabel('Question (English)').fill('Which evening suits you?');
  await page.getByLabel('Question (Bulgarian)').fill('Коя вечер ти е удобна?');
  await page.getByLabel('Option 1 (English)').fill('Friday');
  await page.getByLabel('Option 1 (Bulgarian)').fill('Петък');
  await page.getByLabel('Option 2 (English)').fill('Saturday');
  await page.getByLabel('Option 2 (Bulgarian)').fill('Събота');
  await page.getByRole('button', { name: 'Save the poll' }).click();
  await expect(page.getByText('Poll saved.')).toBeVisible();
  await signOut(page);

  await signIn(page, ...MEMBER);
  const card = page.getByRole('region', { name: 'Waiting for your confirmation' });
  await expect(card.getByRole('link', { name: TITLE })).toBeVisible();
  await page.goto('/news');
  const article = page
    .getByRole('article')
    .filter({ has: page.getByRole('link', { name: TITLE }) });
  await expect(article.getByText('Important')).toBeVisible();
  await expect(article.getByText(/^Poll, closes /)).toBeVisible();

  await page.goto(`/news/${POST}`);
  await page.getByRole('button', { name: 'I have read this' }).click();
  await expect(page.getByText(/^Confirmed on /)).toBeVisible();
  await expect(page.getByText('Thank you, your confirmation is saved.')).toHaveCount(0, {
    timeout: 15_000,
  });
  await page.getByRole('radio', { name: 'Saturday' }).check();
  await page.getByRole('button', { name: 'Vote' }).click();
  await expect(page.getByText('1 vote · 100%')).toBeVisible();
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Waiting for your confirmation' })).toHaveCount(0);
  expect(problems).toEqual([]);
});

test('a member going to an event brings two guests, at 320 px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await signIn(page, ...ADVISOR);
  await page.goto('/events/ev-ch1-meeting-next/edit');
  // A chapter meeting is a closed work: no guest setting until it is relabelled a public ceremony.
  await expect(page.getByRole('combobox', { name: /Guests per member/ })).toHaveCount(0);
  await page.getByRole('radio', { name: /^Public ceremony/ }).check();
  await page.getByRole('combobox', { name: /Guests per member/ }).click();
  await page.getByRole('option', { name: 'Up to 2 guests' }).click();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Changes saved.').first()).toBeVisible();
  await signOut(page);

  await signIn(page, ...MEMBER);
  await page.goto('/events/ev-ch1-meeting-next');
  const guests = page.getByRole('group', { name: 'Guests coming with me' });
  await guests.getByRole('button', { name: 'One guest more' }).click();
  await expect(page.getByText('You are bringing 1 guest.')).toBeVisible();
  await guests.getByRole('button', { name: 'One guest more' }).click();
  await expect(page.getByText('Going, plus 2 guests')).toBeVisible();
  await expect(guests.getByRole('button', { name: 'One guest more' })).toBeDisabled();
  await expectNoHorizontalScroll(page);
});

test('the notifications page offers phone notifications for this device', async ({ page }) => {
  await signIn(page, ...MEMBER);
  await page.goto('/notifications?tab=preferences');
  await expect(
    page.getByRole('heading', { name: 'Phone and desktop notifications' }),
  ).toBeVisible();
  await expect(
    page.getByRole('switch', { name: 'Phone notifications for Announcements' }),
  ).toBeChecked();
});
