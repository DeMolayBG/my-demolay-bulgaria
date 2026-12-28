import { fireEvent } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { db } from '@/data/store';
import type { DemoPersonaId, PollResults } from '@/domain';
import AnnouncementEditorPage from '@/features/content/pages/AnnouncementEditorPage';
import NewsDetailPage from '@/features/news/pages/NewsDetailPage';
import NewsFeedPage from '@/features/news/pages/NewsFeedPage';
import { clock } from '@/lib/clock';
import { axeViolations, renderWithProviders, screen, summarizeViolations, within } from '@/test';

const POST_ID = 'ann-ch1-installation';
const TITLE = 'Installation of officers: save the date';
const POLL_ID = 'poll-test';

/** A poll on the ch-1 installation post, open for a week, by the post's author. */
function seedPoll(results: PollResults = 'anonymous') {
  const now = clock.now().getTime();
  db.upsert('polls', {
    id: POLL_ID,
    postId: POST_ID,
    eventId: null,
    question: { en: 'Which date suits you?', bg: 'Коя дата ти е удобна?' },
    kind: 'single',
    maxChoices: null,
    results,
    closesAt: new Date(now + 7 * 24 * 3600 * 1000).toISOString(),
    closedEarlyAt: null,
    createdBy: 'u-officer',
    createdAt: new Date(now).toISOString(),
    options: [
      { id: 'opt-a', label: { en: 'Friday', bg: 'Петък' } },
      { id: 'opt-b', label: { en: 'Saturday', bg: 'Събота' } },
    ],
  });
}

function renderDetail(persona: DemoPersonaId = 'active_member') {
  return renderWithProviders(<NewsDetailPage />, {
    route: `/news/${POST_ID}`,
    path: '/news/:postId',
    persona,
  });
}

describe('polls (M2j.3)', () => {
  it('shows "Poll, closes <date>" on the post card', async () => {
    seedPoll();
    renderWithProviders(<NewsFeedPage />, { route: '/news', path: '/news' });
    const card = (await screen.findByRole('link', { name: TITLE })).closest('article');
    expect(within(card as HTMLElement).getByText(/^Poll, closes /)).toBeInTheDocument();
  });

  it('lets a reader vote, then shows the results in text', async () => {
    seedPoll();
    const { user } = renderDetail();
    expect(await screen.findByText('Which date suits you?')).toBeInTheDocument();
    expect(screen.getByText(/The results appear after you vote/)).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Saturday' }));
    await user.click(screen.getByRole('button', { name: 'Vote' }));
    expect(await screen.findByText('Your vote is saved.')).toBeInTheDocument();
    expect(await screen.findByText('1 vote · 100%')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Change my vote' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'See who voted' })).not.toBeInTheDocument();
  });

  it('never offers names for an anonymous poll, even to its author', async () => {
    seedPoll('anonymous');
    renderDetail('chapter_secretary');
    await screen.findByText('Which date suits you?');
    expect(screen.queryByRole('button', { name: 'See who voted' })).not.toBeInTheDocument();
  });

  it('shows the author of a named poll who chose what, in a dialog', async () => {
    seedPoll('named');
    db.upsert('pollVotes', {
      id: `${POLL_ID}:opt-a:u-member`,
      pollId: POLL_ID,
      optionId: 'opt-a',
      userId: 'u-member',
      votedAt: clock.now().toISOString(),
    });
    const { user } = renderDetail('chapter_secretary');
    await user.click(await screen.findByRole('button', { name: 'See who voted' }));
    const dialog = await screen.findByRole('dialog', { name: 'Who chose what' });
    expect(within(dialog).getByRole('heading', { name: 'Friday (1)' })).toBeInTheDocument();
  });

  it('creates a poll under a saved post, with options moved by buttons', async () => {
    const { user } = renderWithProviders(<AnnouncementEditorPage />, {
      route: `/content/${POST_ID}/edit`,
      path: '/content/:postId/edit',
      persona: 'chapter_chairman',
    });
    await user.click(await screen.findByRole('button', { name: 'Add a poll' }));
    fireEvent.change(screen.getByLabelText('Question (English)'), {
      target: { value: 'Bring a dish?' },
    });
    fireEvent.change(screen.getByLabelText('Question (Bulgarian)'), {
      target: { value: 'Ще донесеш ли ястие?' },
    });
    fireEvent.change(screen.getByLabelText('Option 1 (English)'), { target: { value: 'Yes' } });
    fireEvent.change(screen.getByLabelText('Option 1 (Bulgarian)'), { target: { value: 'Да' } });
    fireEvent.change(screen.getByLabelText('Option 2 (English)'), { target: { value: 'No' } });
    fireEvent.change(screen.getByLabelText('Option 2 (Bulgarian)'), { target: { value: 'Не' } });
    await user.click(screen.getByRole('button', { name: 'Move option 2 up' }));
    expect(screen.getByLabelText('Option 1 (English)')).toHaveValue('No');
    await user.click(screen.getByRole('button', { name: 'Save the poll' }));
    expect(await screen.findByText('Poll saved.')).toBeInTheDocument();
    const stored = db.find('polls', (p) => p.postId === POST_ID)[0];
    expect(stored?.options.map((o) => o.label.en)).toEqual(['No', 'Yes']);
    expect(stored?.results).toBe('anonymous');
  });

  it('has no axe violations on the poll and its editor', async () => {
    seedPoll('named');
    const view = renderDetail();
    await screen.findByText('Which date suits you?');
    expect(summarizeViolations(await axeViolations(view.container))).toEqual([]);
    view.unmount();
    const editor = renderWithProviders(<AnnouncementEditorPage />, {
      route: `/content/${POST_ID}/edit`,
      path: '/content/:postId/edit',
      persona: 'chapter_chairman',
    });
    await screen.findByRole('button', { name: 'Save the poll' });
    expect(summarizeViolations(await axeViolations(editor.container))).toEqual([]);
  });
});

describe('event polls (M2j.3)', () => {
  it('shows the poll of an event on its page', async () => {
    const { default: EventDetailPage } = await import('@/features/events/pages/EventDetailPage');
    seedPoll();
    const poll = db.get('polls', POLL_ID);
    if (!poll) throw new Error('poll missing');
    db.upsert('polls', { ...poll, postId: null, eventId: 'ev-ch1-meeting-next' });
    renderWithProviders(<EventDetailPage />, {
      route: '/events/ev-ch1-meeting-next',
      path: '/events/:eventId',
    });
    expect(await screen.findByText('Which date suits you?')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Friday' })).toBeInTheDocument();
  });
});
