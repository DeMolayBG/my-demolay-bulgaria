import { Fragment, type ReactNode } from 'react';
import { render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import ChapterPage from '@web/app/[lang]/chapters/[slug]/page';
import ChaptersPage from '@web/app/[lang]/chapters/page';
import EventsPage from '@web/app/[lang]/events/page';
import NewsItemPage from '@web/app/[lang]/news/[slug]/page';
import NewsPage from '@web/app/[lang]/news/page';
import { fixtureChapters, fixtureEvents, fixturePosts } from '@web/fixtures';
import { dictionary } from '@web/i18n';
import type * as PublicDataModule from '@web/lib/publicData';
import type { PublicData } from '@web/lib/publicData.types';
import { eventDates, localized } from '@web/lib/publicFormat';
import { LANGS } from '@web/lib/routes';
import { axeViolations } from '@web/test/a11y';

import { ChapterList } from './ChapterList';
import { LatestNews } from './LatestNews';
import { NextEvents } from './NextEvents';

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
}));

/** `null` leaves the real reader; a test sets another to change what the database says. */
const source = vi.hoisted(() => ({ data: null as PublicData | null }));
vi.mock('@web/lib/publicData', async (original) => {
  const actual = await original<typeof PublicDataModule>();
  return { publicData: () => source.data ?? actual.publicData() };
});

afterEach(() => {
  source.data = null;
});

const failed = () => Promise.resolve({ ok: false } as const);
const FAILING: PublicData = {
  chapters: failed,
  chapter: failed,
  posts: failed,
  post: failed,
  events: failed,
};
const empty = <T,>(data: T) => Promise.resolve({ ok: true as const, data });
const EMPTY: PublicData = {
  chapters: () => empty([]),
  chapter: () => empty(null),
  posts: () => empty({ items: [], total: 0 }),
  post: () => empty(null),
  events: () => empty([]),
};

const props = <T,>(lang: string, extra: Record<string, string> = {}, search = {}) =>
  ({
    params: Promise.resolve({ lang, ...extra }),
    searchParams: Promise.resolve(search),
  }) as unknown as T;

describe.each(LANGS)('the pages from the database in %s', (lang) => {
  const t = dictionary(lang);
  const chapter = fixtureChapters[0]!;
  const post = fixturePosts[0]!;

  async function show(page: ReactNode | Promise<ReactNode>) {
    const view = render(<main lang={lang}>{await page}</main>);
    expect(await axeViolations(view.container)).toEqual([]);
    return view;
  }

  const hrefs = () => screen.queryAllByRole('link').map((link) => link.getAttribute('href'));

  it('lists the chapters by city', async () => {
    await show(ChaptersPage(props(lang)));
    const cities = fixtureChapters.map((c) => localized(lang, c, 'city'));
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(
      cities.sort((a, b) => a.localeCompare(b, lang)),
    );
  });

  it('a chapter: its details, its news and a Join that preselects it', async () => {
    const { container } = await show(ChapterPage(props(lang, { slug: chapter.slug })));
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      localized(lang, chapter, 'name'),
    );
    expect(container).toHaveTextContent('2021');
    expect(screen.getByRole('link', { name: t.nav.join })).toHaveAttribute(
      'href',
      `/${lang}/join?chapter=${chapter.slug}`,
    );
    expect(hrefs()).toContain(`/${lang}/news/${post.public_slug}`);
  });

  it('a chapter described in the other language only says so, in that language', async () => {
    const other = lang === 'bg' ? 'en' : 'bg';
    const only = {
      ...chapter,
      founded_at: null,
      [`description_${lang}`]: '',
      [`description_${other}`]: 'Only here.',
    };
    source.data = { ...EMPTY, chapter: () => empty(only) };
    await show(ChapterPage(props(lang, { slug: chapter.slug })));
    expect(screen.getByText(t.chapters.notTranslated)).toBeInTheDocument();
    expect(screen.getByText('Only here.').closest('[lang]')).toHaveAttribute('lang', other);
  });

  it('a translated chapter description has no such note', async () => {
    await show(ChapterPage(props(lang, { slug: chapter.slug })));
    expect(screen.queryByText(t.chapters.notTranslated)).not.toBeInTheDocument();
  });

  it('shows twelve news to a page', async () => {
    const first = await show(NewsPage(props(lang)));
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(12);
    expect(screen.getByRole('link', { name: t.news.older })).toHaveAttribute(
      'href',
      `/${lang}/news?page=2`,
    );
    first.unmount();
    await show(NewsPage(props(lang, {}, { page: '2' })));
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(2);
    expect(screen.getByRole('link', { name: t.news.newer })).toHaveAttribute(
      'href',
      `/${lang}/news`,
    );
  });

  it('a page past the last one leads back', async () => {
    await show(NewsPage(props(lang, {}, { page: '9' })));
    expect(screen.getByRole('link', { name: t.news.firstPage })).toBeInTheDocument();
  });

  it('shows HTML in a post as text', async () => {
    const { container } = await show(NewsItemPage(props(lang, { slug: post.public_slug })));
    expect(container).toHaveTextContent('<script>alert(1)</script>');
    expect(container.querySelector('script, b, img')).toBeNull();
  });

  it('events: by month, with cancelled and month-only ones, and no page of their own', async () => {
    const { container } = await show(EventsPage(props(lang)));
    const events = fixtureEvents();
    for (const event of events)
      expect(
        screen.getByRole('heading', { level: 3, name: localized(lang, event, 'title') }),
      ).toBeInTheDocument();
    expect(screen.getByText(t.events.cancelled)).toBeInTheDocument();
    expect(container).toHaveTextContent(eventDates(lang, events[3]!));
    expect(eventDates(lang, events[3]!)).not.toMatch(/\b15\b/);
    // The hour of an event is not public, so it is not in the page's code either.
    const times = [...container.querySelectorAll('time')].map((time) => time.dateTime);
    expect(times).toHaveLength(events.length);
    for (const time of times) expect(time).toMatch(/^\d{4}-\d{2}(-\d{2})?$/);
    expect(container).toHaveTextContent(t.events.obligatoryDays.parents);
    expect(hrefs().every((address) => address?.startsWith(`/${lang}/join`))).toBe(true);
  });

  it.each([
    ['chapter', ChapterPage],
    ['news', NewsItemPage],
  ] as const)('an unknown %s is a 404', async (_name, Page) => {
    for (const slug of ['nothing-here', 'Not%20a%20slug'])
      await expect(Page(props(lang, { slug }))).rejects.toThrow('NOT_FOUND');
  });

  it('a failing database gives every page a notice, not an error', async () => {
    source.data = FAILING;
    for (const page of [
      () => ChaptersPage(props(lang)),
      () => ChapterPage(props(lang, { slug: chapter.slug })),
      () => NewsPage(props(lang)),
      () => NewsItemPage(props(lang, { slug: post.public_slug })),
      () => EventsPage(props(lang)),
      () => ChapterList({ lang }),
      () => LatestNews({ lang }),
      () => NextEvents({ lang }),
    ]) {
      const view = await show(page());
      expect(view.container).toHaveTextContent(t.common.unavailable);
      view.unmount();
    }
  });

  it('empty lists say so, and the home page leaves its sections out', async () => {
    source.data = EMPTY;
    for (const [page, text] of [
      [() => ChaptersPage(props(lang)), t.chapters.none],
      [() => NewsPage(props(lang)), t.news.none],
      [() => EventsPage(props(lang)), t.events.none],
    ] as const) {
      const view = await show(page());
      expect(view.container).toHaveTextContent(text);
      view.unmount();
    }
    for (const section of [ChapterList, LatestNews, NextEvents])
      expect(await section({ lang })).toBeNull();
  });

  it('home sections: three news, three events and the chapters', async () => {
    const sections = await Promise.all([
      LatestNews({ lang }),
      NextEvents({ lang }),
      ChapterList({ lang }),
    ]);
    await show(sections.map((section, index) => <Fragment key={index}>{section}</Fragment>));
    const region = (name: string) => within(screen.getByRole('region', { name }));
    expect(region(t.news.homeTitle).getAllByRole('heading', { level: 3 })).toHaveLength(3);
    expect(region(t.events.homeTitle).getAllByRole('heading', { level: 3 })).toHaveLength(3);
    expect(region(t.chapters.homeTitle).getAllByRole('heading', { level: 3 })).toHaveLength(5);
  });
});
