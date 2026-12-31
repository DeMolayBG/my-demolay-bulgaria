import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { FOUNDATION_PAYMENT_DETAILS } from '@demolay-bg/domain/foundation';
import About, { generateMetadata as aboutMetadata } from '@web/app/[lang]/about/page';
import Charity from '@web/app/[lang]/charity/page';
import Donate from '@web/app/[lang]/donate/page';
import Home from '@web/app/[lang]/page';
import Parents from '@web/app/[lang]/parents/page';
import Privacy from '@web/app/[lang]/privacy/page';
import Programmes from '@web/app/[lang]/programmes/page';
import { dictionary } from '@web/i18n';
import { axeViolations } from '@web/test/a11y';

import { contentSection, loadContent, type ContentStatus } from './content';
import type * as ContentModule from './content';
import { LANGS } from './routes';

// The home page's data sections are M5.5's and have their own tests.
vi.mock('@web/components/data/LatestNews', () => ({ LatestNews: () => null }));
vi.mock('@web/components/data/NextEvents', () => ({ NextEvents: () => null }));
vi.mock('@web/components/data/ChapterList', () => ({ ChapterList: () => null }));

/** `null` leaves the file's own status; the draft bar's test sets it, so approving a text breaks nothing. */
const forced = vi.hoisted(() => ({ status: null as ContentStatus | null }));
vi.mock('./content', async (original) => {
  const actual = await original<typeof ContentModule>();
  return {
    ...actual,
    loadContent: (...args: Parameters<typeof actual.loadContent>) => {
      const content = actual.loadContent(...args);
      return forced.status ? { ...content, status: forced.status } : content;
    },
  };
});

afterEach(() => {
  forced.status = null;
  vi.unstubAllEnvs();
});

type Page = (props: {
  params: Promise<{ lang: string }>;
  searchParams: Promise<Record<string, never>>;
}) => Promise<ReactNode>;

const PAGES = {
  home: Home,
  about: About,
  programmes: Programmes,
  charity: Charity,
  donate: Donate,
  parents: Parents,
  privacy: Privacy,
} satisfies Record<string, Page>;

async function show(page: Page, lang: string) {
  const ui = await page({ params: Promise.resolve({ lang }), searchParams: Promise.resolve({}) });
  return render(<main lang={lang}>{ui}</main>);
}

describe.each(LANGS)('the pages in %s', (lang) => {
  const t = dictionary(lang);

  it.each(Object.entries(PAGES))(
    '%s has its title as the only h1 and no axe violations',
    async (name, page) => {
      const { container } = await show(page, lang);
      const { title } = loadContent(name as keyof typeof PAGES, lang);
      expect(screen.getByRole('heading', { level: 1, name: title })).toBeInTheDocument();
      expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
      expect(await axeViolations(container)).toEqual([]);
      expect(container.innerHTML).not.toMatch(/mailto:|@[a-z0-9-]+\.[a-z]{2}/i);
    },
  );

  it('shows the draft bar on staging only, and only for a draft', async () => {
    forced.status = 'draft';
    const view = await show(About, lang);
    expect(screen.queryByText(t.common.draft)).not.toBeInTheDocument();
    view.unmount();
    vi.stubEnv('WEB_ENV', 'staging');
    const staging = await show(About, lang);
    expect(screen.getByText(t.common.draft)).toBeInTheDocument();
    staging.unmount();
    forced.status = 'approved';
    await show(About, lang);
    expect(screen.queryByText(t.common.draft)).not.toBeInTheDocument();
  });

  it('takes the metadata from the file', async () => {
    const metadata = await aboutMetadata({
      params: Promise.resolve({ lang }),
      searchParams: Promise.resolve({}),
    });
    expect(metadata.title).toBe(loadContent('about', lang).title);
    expect(metadata.description).toBe(loadContent('about', lang).description);
  });

  it('names the seven precepts in the order of DeMolay International', () => {
    const names = {
      en: [
        'Filial Love',
        'Reverence for Sacred Things',
        'Courtesy',
        'Comradeship',
        'Fidelity',
        'Cleanness',
        'Patriotism',
      ],
      bg: [
        'Синовна любов',
        'Благоговение към свещените неща',
        'Учтивост',
        'Другарство',
        'Вярност',
        'Чистота',
        'Патриотизъм',
      ],
    };
    const precepts = contentSection(loadContent('about', lang), 'precepts');
    expect(precepts.items.map((i) => i.title)).toEqual(names[lang]);
  });

  it('names the seven obligatory days as the member app does', () => {
    const file = path.resolve(process.cwd(), `../member/src/i18n/${lang}.json`);
    const member = JSON.parse(readFileSync(file, 'utf8')) as {
      obligatoryDayNames: Record<string, string>;
    };
    const days = contentSection(loadContent('programmes', lang), 'days');
    const order = [
      'frank_land',
      'comfort',
      'patriots',
      'devotional',
      'educational',
      'parents',
      'government',
    ];
    expect(days.items.map((i) => i.title)).toEqual(
      order.map((id) => member.obligatoryDayNames[id]),
    );
  });

  it('donate shows the account and copies the IBAN, saying so', async () => {
    const user = userEvent.setup();
    await show(Donate, lang);
    const { holder, iban, bic } = FOUNDATION_PAYMENT_DETAILS;
    expect(screen.getByText(holder)).toBeInTheDocument();
    expect(screen.getByText(bic)).toBeInTheDocument();
    expect(screen.getByText('Дарение')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: t.donate.copy }));
    expect(await navigator.clipboard.readText()).toBe(iban);
    expect(screen.getByRole('status')).toHaveTextContent(t.donate.copied);
  });

  it('donate says when the IBAN could not be copied', async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));
    await show(Donate, lang);
    await user.click(screen.getByRole('button', { name: t.donate.copy }));
    expect(screen.getByRole('status')).toHaveTextContent(t.donate.copyFailed);
  });

  it('donate links to the member area only when it has an address', async () => {
    const view = await show(Donate, lang);
    expect(screen.queryByRole('link', { name: t.donate.member })).not.toBeInTheDocument();
    view.unmount();
    vi.stubEnv('NEXT_PUBLIC_MEMBER_URL', 'https://members.example');
    await show(Donate, lang);
    expect(screen.getByRole('link', { name: t.donate.member })).toHaveAttribute(
      'href',
      'https://members.example/donate',
    );
  });
});

describe('facts the product owner settled', () => {
  /** The files of the website whose text matches, this test aside. */
  const filesSaying = (wrong: RegExp) => {
    const skipped = new Set([
      'node_modules',
      '.next',
      'coverage',
      'playwright-report',
      'test-results',
    ]);
    const found: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const full = path.join(dir, name);
        if (skipped.has(name) || full === import.meta.filename) continue;
        if (statSync(full).isDirectory()) walk(full);
        else if (/\.(ts|tsx|mjs|json|md|css)$/.test(name) && wrong.test(readFileSync(full, 'utf8')))
          found.push(full);
      }
    };
    walk(process.cwd());
    return found;
  };

  it('never gives the age as 14 to 21', () => {
    expect(filesSaying(/14\s*(–|-|—|to|до)\s*21/)).toEqual([]);
  });

  // DeMolay International elects for three, four or six months; in Bulgaria a term is one year.
  it('never says that a chapter chooses new leaders every few months', () => {
    expect(filesSaying(/(three|four|six) months|(три|четири|шест) месеца/i)).toEqual([]);
  });
});
