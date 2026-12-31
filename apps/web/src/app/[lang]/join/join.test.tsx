import { enquirySubmitRequestSchema } from '@db/contracts/functions';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { dictionary } from '@web/i18n';
import { LANGS } from '@web/lib/routes';
import { axeViolations } from '@web/test/a11y';

import { EnquiryForm } from './EnquiryForm';
import Page, { generateMetadata } from './page';
import { emptyValues, toInput, validate } from './rules';

const URL_ = 'https://db.example/functions/v1/enquiry-submit';
const chapters = [
  { id: 'c0a00000-0000-4000-8000-000000000001', slug: 'demo-sofia', label: 'Sofia' },
];

type Reply = [status: number, body: unknown];
const received: Reply = [200, { received: true }];
const error = (status: number, key: string, field?: string): Reply => [
  status,
  { error: { status, key, ...(field && { field }) } },
];

/** A stub of `enquiry-submit` that accepts only what the contract accepts. */
function stubFunction({
  under14 = true,
  replies = [] as Reply[],
  tokenReply = [] as Reply[],
} = {}) {
  const sent: Record<string, unknown>[] = [];
  let tokens = 0;
  const fetch = vi.fn((url: string, init: RequestInit) => {
    expect(url).toBe(URL_);
    const body = enquirySubmitRequestSchema.parse(JSON.parse(init.body as string));
    let reply: Reply;
    if (body.action === 'token')
      reply = tokenReply.shift() ?? [200, { token: `t${++tokens}`, under14 }];
    else {
      sent.push(body);
      reply = replies.shift() ?? received;
    }
    return Promise.resolve(new Response(JSON.stringify(reply[1]), { status: reply[0] }));
  });
  vi.stubGlobal('fetch', fetch);
  return { sent, fetch };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function show(lang: 'bg' | 'en' = 'en', props: { memberUrl?: string; chapterId?: string } = {}) {
  const t = dictionary(lang).join;
  const view = render(
    <main lang={lang}>
      <EnquiryForm lang={lang} t={t} url={URL_} chapters={chapters} minFillMs={0} {...props} />
    </main>,
  );
  return { ...view, t, user: userEvent.setup() };
}

const radio = (name: string) => screen.getByRole('radio', { name });
const box = (name: string) => screen.getByRole('textbox', { name });

async function fill({ t, user }: ReturnType<typeof show>, enquirer: string) {
  await user.click(radio(enquirer));
  const parent = enquirer === t.enquirers.parent;
  await user.type(box(parent ? t.parentFirstName : t.firstName), 'Ivo');
  await user.type(box(t.email), 'ivo@example.com');
  await user.click(screen.getByRole('checkbox', { name: t.accept }));
}

const send = (view: ReturnType<typeof show>) =>
  view.user.click(screen.getByRole('button', { name: view.t.send }));

describe('the rules', () => {
  const filled = {
    ...emptyValues(),
    enquirer: 'young_man' as const,
    ageBand: '14_17' as const,
    firstName: ' Ivo ',
    email: ' ivo@example.com ',
    privacyAccepted: true,
  };

  it('asks for who, a name, a contact and the tick', () => {
    expect(validate(emptyValues())).toEqual({
      enquirer: 'enquirerRequired',
      firstName: 'nameRequired',
      email: 'contactRequired',
      privacyAccepted: 'privacyRequired',
    });
  });

  it('asks a young man for his age, and at 12 or 13 for a parent', () => {
    expect(validate({ ...filled, ageBand: '' })).toEqual({ ageBand: 'ageBandRequired' });
    expect(validate({ ...filled, ageBand: '12_13' })).toEqual({ parentEmail: 'parentRequired' });
    expect(validate({ ...filled, ageBand: '12_13', parentPhone: '0888 123 456' })).toEqual({});
  });

  it('checks an address and a number as the database does', () => {
    expect(validate({ ...filled, email: 'ivo@example' })).toEqual({ email: 'emailInvalid' });
    expect(validate({ ...filled, phone: '12ab' })).toEqual({ phone: 'phoneInvalid' });
  });

  it('sends trimmed fields, and an age and a parent only where they belong', () => {
    const values = { ...filled, parentEmail: 'p@example.com' };
    expect(toInput(values, 'bg')).toEqual({
      enquirer: 'young_man',
      ageBand: '14_17',
      firstName: 'Ivo',
      email: 'ivo@example.com',
      locale: 'bg',
      privacyAccepted: true,
    });
    const other = toInput({ ...values, enquirer: 'other' }, 'en');
    expect(other).not.toHaveProperty('ageBand');
    expect(other).not.toHaveProperty('parentEmail');
  });
});

describe.each(LANGS)('the form in %s', (lang) => {
  it('shows errors in a summary and beside the fields, and keeps what was typed', async () => {
    const { sent } = stubFunction();
    const view = show(lang);
    const { t, user, container } = view;
    await user.type(box(t.firstName), 'Ivo');
    await send(view);

    const summary = screen.getByRole('group', { name: t.errors.summary });
    expect(summary).toHaveFocus();
    await user.click(within(summary).getByRole('link', { name: t.errors.contactRequired }));
    expect(box(t.email)).toHaveFocus();
    expect(box(t.email)).toHaveAccessibleDescription(
      expect.stringContaining(t.errors.contactRequired) as string,
    );
    expect(box(t.firstName)).toHaveValue('Ivo');
    expect(sent).toHaveLength(0);
    expect(await axeViolations(container)).toEqual([]);
  });

  it.each(['young_man', 'parent', 'organisation', 'other'] as const)(
    'sends the enquiry of %s and thanks',
    async (enquirer) => {
      const { sent } = stubFunction();
      const view = show(lang);
      const { t, user } = view;
      await fill(view, t.enquirers[enquirer]);
      if (enquirer === 'young_man') await user.click(radio(t.ageBands['18_21']));
      expect(screen.queryByText(t.childName) !== null).toBe(enquirer === 'parent');
      await send(view);

      const title = await screen.findByRole('heading', { name: t.done.title });
      expect(title).toHaveFocus();
      expect(screen.getByText(t.done.text)).toBeInTheDocument();
      expect(screen.queryByDisplayValue('ivo@example.com')).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: t.done.apply })).not.toBeInTheDocument();
      expect(sent).toMatchObject([
        { token: 't1', website: '', input: { enquirer, firstName: 'Ivo', locale: lang } },
      ]);
    },
  );

  it('under 14 with the setting on: asks for a parent and says he is written to first', async () => {
    const { sent } = stubFunction();
    const view = show(lang, { memberUrl: 'https://members.example' });
    const { t, user, container } = view;
    await fill(view, t.enquirers.young_man);
    await user.click(radio(t.ageBands['12_13']));
    expect(screen.getByText(t.parentFirst)).toBeInTheDocument();
    await send(view);
    expect(box(t.parentEmail)).toHaveAccessibleDescription(
      expect.stringContaining(t.errors.parentRequired) as string,
    );
    expect(await axeViolations(container)).toEqual([]);

    await user.type(box(t.parentPhone), '0888 123 456');
    await send(view);
    await screen.findByRole('heading', { name: t.done.title });
    expect(screen.getByText(t.done.parentFirst)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: t.done.apply })).not.toBeInTheDocument();
    expect(sent).toMatchObject([
      { input: { enquirer: 'young_man', ageBand: '12_13', parentPhone: '0888 123 456' } },
    ]);
  });

  it('under 14 with the setting off: changes to the parent’s form', async () => {
    const { sent } = stubFunction({ under14: false });
    const view = show(lang);
    const { t, user, container } = view;
    await user.click(radio(t.enquirers.young_man));
    await user.click(radio(t.ageBands['12_13']));

    expect(screen.getByRole('group', { name: t.moved.title })).toHaveFocus();
    expect(radio(t.enquirers.parent)).toBeChecked();
    expect(screen.queryByRole('radio', { name: t.ageBands['12_13'] })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: t.parentEmail })).not.toBeInTheDocument();
    expect(screen.getByText(t.childName)).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
    expect(sent).toHaveLength(0);

    await user.click(radio(t.enquirers.young_man));
    expect(screen.queryByText(t.moved.title)).not.toBeInTheDocument();
  });
});

describe('the answers of the function', () => {
  const { t } = { t: dictionary('en').join };

  it.each([
    ['limited', error(409, 'enquiriesDb.errors.rateLimited')],
    ['limited', error(429, 'edgeErrors.errors.rateLimited')],
    ['full', error(409, 'enquiriesDb.errors.tooManyOpen')],
    ['invalid', error(422, 'enquiriesDb.errors.invalidInput')],
    ['unavailable', error(503, 'edgeErrors.errors.notConfigured')],
    ['unavailable', [502, 'bad gateway'] as Reply],
  ] as const)('says %s and keeps what was typed', async (problem, reply) => {
    stubFunction({ replies: [reply] });
    const view = show();
    await fill(view, t.enquirers.other);
    await send(view);
    expect(await screen.findByRole('alert')).toHaveTextContent(t.problems[problem]);
    expect(box(t.email)).toHaveValue('ivo@example.com');
  });

  it('gets a new token when the form is refused as expired, and can send again', async () => {
    const { sent } = stubFunction({ replies: [error(422, 'edgeErrors.errors.invalidRequest')] });
    const view = show();
    await fill(view, t.enquirers.other);
    await send(view);
    expect(await screen.findByRole('alert')).toHaveTextContent(t.problems.refused);
    await send(view);
    await screen.findByRole('heading', { name: t.done.title });
    expect(sent).toMatchObject([{ token: 't1' }, { token: 't2' }]);
  });

  it('asks for the token again when the first call failed', async () => {
    const { sent } = stubFunction({ tokenReply: [error(503, 'edgeErrors.errors.serverError')] });
    const view = show();
    await fill(view, t.enquirers.other);
    await send(view);
    await screen.findByRole('heading', { name: t.done.title });
    expect(sent).toHaveLength(1);
  });

  it('shows a refused field beside it', async () => {
    stubFunction({ replies: [error(422, 'enquiriesDb.errors.invalidInput', 'chapterId')] });
    const view = show('en', { chapterId: chapters[0]!.id });
    await fill(view, t.enquirers.other);
    await send(view);
    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: t.chapter })).toHaveAccessibleDescription(
        t.errors.chapterInvalid,
      ),
    );
  });

  it('links to the application of the chosen chapter once the member app is open', async () => {
    stubFunction();
    const view = show('en', { memberUrl: 'https://members.example', chapterId: chapters[0]!.id });
    await fill(view, t.enquirers.parent);
    await send(view);
    expect(await screen.findByRole('link', { name: t.done.apply })).toHaveAttribute(
      'href',
      'https://members.example/apply?chapter=demo-sofia',
    );
  });

  it('is filled and sent with the keyboard alone', async () => {
    const { sent } = stubFunction();
    const view = show();
    const { user } = view;
    const tabTo = async (target: HTMLElement) => {
      for (let i = 0; i < 30 && document.activeElement !== target; i++) await user.tab();
      expect(target).toHaveFocus();
    };
    await user.tab();
    await user.keyboard(' ');
    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}');
    expect(radio(t.enquirers.other)).toBeChecked();
    await tabTo(box(t.firstName));
    await user.keyboard('Ivo');
    await tabTo(box(t.phone));
    await user.keyboard('0888 123 456');
    await tabTo(screen.getByRole('checkbox', { name: t.accept }));
    await user.keyboard(' ');
    await tabTo(screen.getByRole('button', { name: t.send }));
    await user.keyboard('{Enter}');
    await screen.findByRole('heading', { name: t.done.title });
    expect(sent).toHaveLength(1);
  });

  it('keeps nothing in the browser', async () => {
    stubFunction();
    const store = vi.spyOn(Storage.prototype, 'setItem');
    const view = show();
    await fill(view, t.enquirers.other);
    await send(view);
    await screen.findByRole('heading', { name: t.done.title });
    expect(store).not.toHaveBeenCalled();
    expect(document.cookie).toBe('');
  });
});

describe.each(LANGS)('the page in %s', (lang) => {
  const t = dictionary(lang).join;
  const open = async (chapter?: string) =>
    render(
      <main lang={lang}>
        {await Page({
          params: Promise.resolve({ lang }),
          searchParams: Promise.resolve(chapter ? { chapter } : {}),
        })}
      </main>,
    );

  it('preselects the chapter of the address and offers "not sure"', async () => {
    vi.stubEnv('NEXT_PUBLIC_ENQUIRY_URL', URL_);
    stubFunction();
    const { container } = await open('demo-varna');
    const select = screen.getByRole('combobox', { name: t.chapter });
    expect(within(select).getByRole('option', { name: t.notSure })).toBeInTheDocument();
    expect(within(select).getByRole<HTMLOptionElement>('option', { selected: true }).text).toMatch(
      lang === 'bg' ? /Варна/ : /Varna/,
    );
    expect(await axeViolations(container)).toEqual([]);
  });

  it('says the form is not open without an address for it', async () => {
    await open();
    expect(screen.getByText(t.closed)).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('has its title and description', async () => {
    const metadata = await generateMetadata({
      params: Promise.resolve({ lang }),
      searchParams: Promise.resolve({}),
    });
    expect(metadata).toMatchObject({ title: t.title, description: t.lead });
  });
});
