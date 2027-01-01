import { describe, expect, it } from 'vitest';

import { db } from '@/data/store';
import type { DemoPersonaId } from '@/domain';
import { axeViolations, renderWithProviders, screen, summarizeViolations } from '@/test';

import { ChapterBylawsCard } from './ChapterBylawsCard';

function renderCard(persona: DemoPersonaId, lang: 'en' | 'bg' = 'en') {
  return renderWithProviders(<ChapterBylawsCard chapterId="ch-1" />, {
    route: '/chapter',
    path: '/chapter',
    persona,
    lang,
  });
}

function addBylaws() {
  const any = db.list('resources').find((r) => r.status === 'active' && r.chapterId === 'ch-1');
  if (!any) throw new Error('the seed has no chapter resource');
  db.upsert('resources', {
    ...any,
    id: 'res-bylaws-ch1',
    category: 'bylaws',
    translations: {
      en: { title: 'Chapter by-laws (fictional)', description: '' },
      bg: { title: 'Устав на обителта (измислен)', description: '' },
    },
  });
}

describe('ChapterBylawsCard', () => {
  it('offers the Chairman the way to send the by-laws while the library holds none', async () => {
    const { container } = renderCard('chapter_chairman');
    expect(
      await screen.findByText('The library holds no by-laws for this chapter yet.'),
    ).toBeVisible();
    expect(screen.getByRole('link', { name: 'Send the by-laws' })).toHaveAttribute(
      'href',
      '/resources?view=mine&new=1&category=bylaws',
    );
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
  });

  it('shows nothing to a member while there are no by-laws', async () => {
    renderCard('active_member');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole('heading', { name: 'By-laws' })).not.toBeInTheDocument();
  });

  it('lists the by-laws for every member of the chapter, in Bulgarian too', async () => {
    addBylaws();
    const { container } = renderCard('active_member', 'bg');
    expect(await screen.findByText('Устав на обителта (измислен)')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Отвори в библиотеката' })).toHaveAttribute(
      'href',
      '/resources?category=bylaws&scope=chapter',
    );
    expect(screen.queryByRole('link', { name: 'Изпрати устава' })).not.toBeInTheDocument();
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
  });
});
