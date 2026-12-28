import { describe, expect, it } from 'vitest';

import { db } from '@/data/store';
import type { DemoPersonaId } from '@/domain';
import { axeViolations, renderWithProviders, screen, summarizeViolations, within } from '@/test';

import { ChapterSetupCard } from './ChapterSetupCard';

function renderCard(persona: DemoPersonaId, lang: 'en' | 'bg' = 'en') {
  return renderWithProviders(<ChapterSetupCard chapterId="ch-1" />, {
    route: '/chapter',
    path: '/chapter',
    persona,
    lang,
  });
}

describe('ChapterSetupCard', () => {
  it('lets the Chairman answer an office question, which records it', async () => {
    const { user, container } = renderCard('chapter_chairman');
    await user.click(await screen.findByRole('button', { name: 'Answer the questions' }));
    const question = await screen.findByRole('combobox', { name: 'Who is your First Preceptor?' });
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
    await user.click(question);
    await user.click(await screen.findByRole('option', { name: 'Nobody at the moment' }));
    await user.click(screen.getByRole('button', { name: 'Save answers' }));
    expect(await screen.findByText('Answers saved.')).toBeVisible();
    expect(db.find('setupAnswers', (a) => a.officeCode === 'preceptor_1')[0]?.answer).toBe(
      'vacant',
    );
  });

  it('shows the Chairman the review panel', async () => {
    renderCard('chapter_chairman');
    expect(await screen.findByRole('heading', { name: 'Answers to review' })).toBeVisible();
    expect(screen.getByText('Nothing to review.')).toBeVisible();
  });

  it('shows nothing to a member without the grant', async () => {
    renderCard('active_member');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole('button', { name: 'Answer the questions' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Answers to review' })).not.toBeInTheDocument();
  });

  it('renders in Bulgarian, axe clean', async () => {
    const { user, container } = renderCard('chapter_chairman', 'bg');
    await user.click(await screen.findByRole('button', { name: 'Отговори на въпросите' }));
    const section = (await screen.findByRole('heading', { name: 'За твоята обител' })).closest(
      'section',
    ) as HTMLElement;
    expect(
      await within(section).findByRole('combobox', { name: 'Кой е Първи Наставник на обителта?' }),
    ).toBeVisible();
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
  });
});
