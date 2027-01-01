import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

import { FUNCTION, stubEnquiry, TURNSTILE_REQUEST } from './enquiryStub';
import { collectProblems } from './problems';

/*
 * The enquiry form on the production build, so under its real security policy, with the function and
 * Cloudflare's script stubbed (enquiryStub.ts).
 */
async function fits(page: Page) {
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
      `width ${width}`,
    ).toBe(0);
  }
}

const TEXT = {
  bg: {
    young: 'Младеж, който иска да стане член',
    age: '12 или 13',
    first: 'Име',
    email: 'Имейл',
    parentPhone: 'Телефон на родителя',
    accept: 'Прочетох как се използват данните',
    send: 'Изпрати',
    done: 'Съобщението е изпратено',
    summary: 'Проверете формата',
    moved: 'Помолете родител да ни пише вместо вас',
  },
  en: {
    young: 'A young man who wants to join',
    age: '12 or 13',
    first: 'First name',
    email: 'Email',
    parentPhone: "Parent's phone",
    accept: 'I have read how the data is used',
    send: 'Send',
    done: 'Your message is sent',
    summary: 'Please check the form',
    moved: 'Ask a parent to write for you',
  },
} as const;

for (const lang of ['bg', 'en'] as const) {
  test(`a boy of 12 sends an enquiry in ${lang}`, async ({ page }) => {
    const t = TEXT[lang];
    const problems = collectProblems(page);
    const sent = await stubEnquiry(page);
    const response = await page.goto(`/${lang}/join?chapter=demo-varna`);
    expect(response?.headers()['content-security-policy']).toContain(FUNCTION);

    await page.getByRole('button', { name: t.send, exact: true }).click();
    await expect(page.getByRole('group', { name: t.summary })).toBeFocused();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

    await page.getByRole('radio', { name: t.young }).check();
    await page.getByRole('radio', { name: t.age }).check();
    await page.getByRole('textbox', { name: t.first, exact: true }).fill('Иво');
    await page.getByRole('textbox', { name: t.email, exact: true }).fill('ivo@example.com');
    await page.getByRole('textbox', { name: t.parentPhone }).fill('0888 123 456');
    await page.getByRole('checkbox', { name: t.accept }).check();
    await fits(page);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

    // The form waits out the shortest filling time itself.
    await page.getByRole('button', { name: t.send, exact: true }).click();
    await expect(page.getByRole('heading', { name: t.done })).toBeFocused({ timeout: 15_000 });
    await fits(page);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    expect(sent).toMatchObject([
      {
        turnstileToken: 'human',
        input: { enquirer: 'young_man', ageBand: '12_13', locale: lang },
      },
    ]);
    expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0);
    expect(await page.context().cookies()).toEqual([]);
    expect(page.url()).not.toContain('example.com');
    expect(problems.filter((p) => p !== TURNSTILE_REQUEST)).toEqual([]);
  });

  test(`with under-14 off the form asks for a parent in ${lang}`, async ({ page }) => {
    const t = TEXT[lang];
    const problems = collectProblems(page);
    await stubEnquiry(page, { under14: false });
    await page.goto(`/${lang}/join`);
    await page.getByRole('radio', { name: t.young }).check();
    // A click, not `check`: the radio is gone once it is chosen.
    await page.getByRole('radio', { name: t.age }).click();
    await expect(page.getByRole('group', { name: t.moved })).toBeFocused();
    await fits(page);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    expect(problems.filter((p) => p !== TURNSTILE_REQUEST)).toEqual([]);
  });
}

// The explanation is read from the served HTML: an automated browser with scripts off still parses
// `noscript` as if they were on.
test('without JavaScript the page says the form needs it, and has no form', async ({ request }) => {
  const html = await (await request.get('/en/join')).text();
  expect(html).toMatch(/<noscript>.*The form needs JavaScript\..*<\/noscript>/s);
  expect(html).not.toContain('<form');
});
