import { describe, expect, it } from 'vitest';

import { db } from '@/data/store';
import type { DemoPersonaId } from '@/domain';
import HomePage from '@/features/home/pages/HomePage';
import { axeViolations, renderWithProviders, screen, summarizeViolations, within } from '@/test';

import NewsDetailPage from './NewsDetailPage';
import NewsFeedPage from './NewsFeedPage';

const POST_ID = 'ann-ch1-installation';
const TITLE = 'Installation of officers: save the date';

/** M2j.2: the ch-1 installation post, marked important and asking its readers to confirm. */
function markPost() {
  const post = db.get('announcements', POST_ID);
  if (!post) throw new Error('seed post missing');
  db.upsert('announcements', { ...post, important: true, ackRequired: true, ackReminderDays: 3 });
}

function renderDetail(persona: DemoPersonaId = 'active_member', lang: 'en' | 'bg' = 'en') {
  return renderWithProviders(<NewsDetailPage />, {
    route: `/news/${POST_ID}`,
    path: '/news/:postId',
    persona,
    lang,
  });
}

describe('important posts and read confirmations (M2j.2)', () => {
  it('marks an important post in the feed before the pinned marker, in text', async () => {
    markPost();
    renderWithProviders(<NewsFeedPage />, { route: '/news', path: '/news' });
    const link = await screen.findByRole('link', { name: TITLE });
    const card = link.closest('article') as HTMLElement;
    const important = within(card).getByText('Important');
    const pinned = within(card).getByText('Pinned');
    expect(
      important.compareDocumentPosition(pinned) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('lets a reader confirm, then shows the date', async () => {
    markPost();
    const { user } = renderDetail();
    const button = await screen.findByRole('button', { name: 'I have read this' });
    await user.click(button);
    expect(await screen.findByText(/^Confirmed on /)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'I have read this' })).not.toBeInTheDocument();
  });

  it('does not ask the author, and shows the author the confirmation status', async () => {
    markPost();
    renderDetail('chapter_secretary');
    expect(await screen.findByRole('heading', { name: 'Read confirmations' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'I have read this' })).not.toBeInTheDocument();
    expect(screen.getByText(/^0 of \d+ confirmed$/)).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute(
      'aria-valuetext',
      expect.stringMatching(/^0 of \d+ confirmed$/),
    );
    expect(screen.getByRole('tab', { name: /^Not yet \(\d+\)$/ })).toBeInTheDocument();
  });

  it('offers the CSV export to a publisher of the audience only', async () => {
    markPost();
    const first = renderDetail('chapter_chairman');
    expect(await screen.findByRole('button', { name: 'Download CSV' })).toBeInTheDocument();
    first.unmount();
    renderDetail('active_member');
    await screen.findByRole('button', { name: 'I have read this' });
    expect(screen.queryByRole('button', { name: 'Download CSV' })).not.toBeInTheDocument();
  });

  it('shows every reader of an important post who confirmed (owner 2026-12-28)', async () => {
    markPost();
    renderDetail('active_member');
    expect(await screen.findByRole('heading', { name: 'Read confirmations' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /^Not yet \(\d+\)$/ })).toBeInTheDocument();
  });

  it('keeps the names from a reader of a post that is not important', async () => {
    const post = db.get('announcements', POST_ID);
    if (!post) throw new Error('seed post missing');
    db.upsert('announcements', {
      ...post,
      important: false,
      ackRequired: true,
      ackReminderDays: 3,
    });
    renderDetail('active_member');
    await screen.findByRole('button', { name: 'I have read this' });
    expect(screen.queryByRole('heading', { name: 'Read confirmations' })).not.toBeInTheDocument();
  });

  it('lists the unconfirmed post on Home until it is confirmed', async () => {
    markPost();
    renderWithProviders(<HomePage />, { route: '/', path: '/' });
    const card = await screen.findByRole('region', { name: 'Waiting for your confirmation' });
    expect(within(card).getByRole('link', { name: TITLE })).toHaveAttribute(
      'href',
      `/news/${POST_ID}`,
    );
  });

  it('renders the confirmation in Bulgarian', async () => {
    markPost();
    renderDetail('active_member', 'bg');
    expect(await screen.findByRole('button', { name: 'Прочетох това' })).toBeInTheDocument();
    expect(screen.getByText('Важно')).toBeInTheDocument();
  });

  it('has no axe violations on the detail page with the status panel', async () => {
    markPost();
    const { container } = renderDetail('chapter_chairman');
    await screen.findByRole('heading', { name: 'Read confirmations' });
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
  });
});
