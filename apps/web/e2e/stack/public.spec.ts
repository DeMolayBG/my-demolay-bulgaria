import { expect, test, type Page } from '@playwright/test';

import { collectProblems } from '../problems';

import { resetLimits, signIn } from './api';

/*
 * The website against the local full stack (M5.8): what an officer signs off appears at the next
 * request, what is withdrawn or changed is gone at the next request, and a message sent through the
 * public form reaches the Chairman, who marks it answered. The member app's side is its own RPCs.
 */
const CHAPTER_1 = 'c0a00000-0000-4000-8000-000000000001';
const run = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;

const problemsOf = (page: Page) => {
  const problems = collectProblems(page);
  // The stack answers on 127.0.0.1, which is this machine too.
  return () => problems.filter((p) => !p.startsWith('request to 127.0.0.1'));
};

test.beforeAll(() => resetLimits());

test('a post shows once an adult signs it off, and is gone once the sign-off is withdrawn', async ({
  page,
}) => {
  const problems = problemsOf(page);
  const title = `Stack news ${run()}`;
  const input = {
    translations: {
      en: { title, summary: 'A fictional summary.', body: 'A fictional body.' },
      bg: { title: `${title} (bg)`, summary: 'Измислено резюме.', body: 'Измислен текст.' },
    },
    audience: { scope: 'chapter', chapterIds: [CHAPTER_1], visibility: 'all_members' },
    pinned: false,
    attachments: [],
    relatedIds: [],
    photos: [],
    publicMirror: true,
  };
  // u-s03 is a minor of the council; u-s01 may publish but not sign off.
  const minor = await signIn('u-s03');
  const publisher = await signIn('u-s01');
  const chairman = await signIn('u-advisor');
  const { id } = await minor<{ id: string }>('create_post', {
    p_input: input,
    p_request_id: crypto.randomUUID(),
  });
  const published = await publisher<{ publicState: string }>('publish_post', {
    p_id: id,
    p_request_id: crypto.randomUUID(),
  });
  expect(published.publicState).toBe('awaiting_adult');

  const link = page.getByRole('link', { name: title, exact: true });
  await page.goto('/en/news');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(link).toHaveCount(0);

  await chairman('approve_post_public', { p_id: id, p_request_id: crypto.randomUUID() });
  await page.goto('/en/news');
  await link.click();
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
  const address = page.url();
  expect(problems()).toEqual([]);

  await chairman('update_post', {
    p_id: id,
    p_input: { ...input, publicMirror: false },
    p_request_id: crypto.randomUUID(),
  });
  expect((await page.goto(address))?.status()).toBe(404);
  await page.goto('/en/news');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(link).toHaveCount(0);
  await chairman('archive_post', { p_id: id, p_request_id: crypto.randomUUID() });
});

test('an event shows once it is approved, and is gone once its title changes', async ({ page }) => {
  const problems = problemsOf(page);
  const tag = run();
  const title = `Stack ceremony ${tag}`;
  const venue = `Stack hall ${tag}`;
  const start = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
  const input = (name: string) => ({
    translations: {
      en: { title: name, summary: 'A summary.', description: 'A description.' },
      bg: { title: `${name} (bg)`, summary: 'Резюме.', description: 'Описание.' },
    },
    scope: 'chapter',
    chapterId: CHAPTER_1,
    category: 'meeting',
    kind: 'public_ceremony',
    startsAt: start.toISOString(),
    endsAt: new Date(start.getTime() + 60 * 60 * 1000).toISOString(),
    location: {
      name: { en: venue, bg: venue },
      address: { en: '', bg: '' },
      online: false,
      url: null,
    },
    capacity: null,
    registrationDeadline: null,
    participantVisibility: 'organizers',
  });
  const chairman = await signIn('u-advisor');
  const { id } = await chairman<{ id: string }>('create_event', {
    p_input: input(title),
    p_publish: true,
    p_request_id: crypto.randomUUID(),
  });

  const card = page.getByRole('heading', { name: title, exact: true });
  await page.goto('/en/events');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(card).toHaveCount(0);

  await chairman('event_public_set', {
    p_event_id: id,
    p_on: true,
    p_city: { en: 'Sofia', bg: 'София' },
    p_request_id: crypto.randomUUID(),
  });
  await page.goto('/en/events');
  await expect(card).toBeVisible();
  expect(await page.content()).not.toContain(venue);
  expect(problems()).toEqual([]);

  await chairman('update_event', {
    p_event_id: id,
    p_input: input(`${title} changed`),
    p_request_id: crypto.randomUUID(),
  });
  await page.goto('/en/events');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByText(title)).toHaveCount(0);
  await chairman('cancel_event', {
    p_event_id: id,
    p_reason: 'A test',
    p_request_id: crypto.randomUUID(),
  });
});

test('a message from the public form reaches the Chairman and is marked answered', async ({
  page,
}) => {
  const problems = problemsOf(page);
  const tag = run();
  const name = `Enquirer ${tag}`;
  const chairman = await signIn('u-advisor');
  await page.goto('/en/join');
  await page.getByRole('radio', { name: 'A parent or guardian' }).check();
  await page.getByRole('combobox', { name: 'Chapter' }).selectOption(CHAPTER_1);
  await page.getByRole('textbox', { name: "Your first name (the parent's)" }).fill(name);
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill(`${tag}@example.org`);
  await page.getByRole('textbox', { name: 'Message (optional)' }).fill('When do you meet?');
  await page.getByRole('checkbox', { name: 'I have read how the data is used' }).check();
  // The form waits out the shortest filling time itself.
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your message is sent' })).toBeVisible({
    timeout: 20_000,
  });
  expect(problems()).toEqual([]);

  const list = await chairman<{ items: { id: string; firstName: string; status: string }[] }>(
    'enquiry_list',
    { p_status: 'new', p_chapter: CHAPTER_1, p_limit: 100 },
  );
  const found = list.items.find((item) => item.firstName === name);
  expect(found, 'the enquiry is in the Chairman inbox').toBeDefined();
  await chairman('enquiry_set_status', {
    p_id: found!.id,
    p_status: 'answered',
    p_request_id: crypto.randomUUID(),
  });
  expect(await chairman('enquiry_get', { p_id: found!.id })).toMatchObject({
    status: 'answered',
    firstName: name,
    message: 'When do you meet?',
  });
  await chairman('enquiry_delete', { p_id: found!.id, p_request_id: crypto.randomUUID() });
});

test('every page in the sitemap opens without a problem', async ({ page, request, baseURL }) => {
  test.setTimeout(120_000);
  const problems = problemsOf(page);
  const xml = await (await request.get('/sitemap.xml')).text();
  const addresses = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]!));
  // The chapters come from the database, so the list shows that it was read.
  expect(addresses.some((a) => a.pathname.startsWith('/en/chapters/'))).toBe(true);
  for (const address of addresses) {
    const response = await page.goto(new URL(address.pathname, baseURL).href);
    expect(response?.status(), address.pathname).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  }
  expect(problems()).toEqual([]);
});
