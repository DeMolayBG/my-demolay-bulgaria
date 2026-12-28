import { describe, expect, it, vi } from 'vitest';

import { DEMO_USER_IDS } from '@/data/mock/seed/demoAccounts';
import { db } from '@/data/store';
import { axeViolations, renderWithProviders, screen, summarizeViolations, within } from '@/test';

import EventDetailPage from './EventDetailPage';
import EventsPage from './EventsPage';

const MEMBER = DEMO_USER_IDS.active_member;

function renderDetail(eventId: string, persona: 'active_member' | 'parent' = 'active_member') {
  return renderWithProviders(<EventDetailPage />, {
    route: `/events/${eventId}`,
    path: '/events/:eventId',
    persona,
  });
}

function myRsvp(eventId: string) {
  return db.find('rsvps', (r) => r.eventId === eventId && r.userId === MEMBER)[0]?.status ?? null;
}

describe('EventsPage', () => {
  it('lists upcoming events under month headings, soonest first', async () => {
    renderWithProviders(<EventsPage />, { route: '/events', path: '/events' });
    await screen.findByRole('link', { name: 'Exam study session' });
    const monthHeadings = screen
      .getAllByRole('heading', { level: 2 })
      .filter((h) => /\d{4}/.test(h.textContent ?? ''));
    expect(monthHeadings.length).toBeGreaterThan(0);
    const study = screen.getByRole('link', { name: 'Exam study session' });
    const meeting = screen.getByRole('link', { name: 'Working meeting: public speaking' });
    expect(study.compareDocumentPosition(meeting) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const hike = screen.getByRole('link', { name: 'Hiking day on Vitosha' }).closest('article');
    expect(within(hike as HTMLElement).getByText('Cancelled')).toBeInTheDocument();
    const bowling = screen.getByRole('link', { name: 'Bowling night' }).closest('article');
    expect(within(bowling as HTMLElement).getByText('Full')).toBeInTheDocument();
    // the kind of event on the cards
    expect(within(bowling as HTMLElement).getByText('Public ceremony')).toBeInTheDocument();
    expect(
      within(meeting.closest('article') as HTMLElement).getByText('Closed work'),
    ).toBeInTheDocument();
  });

  it('shows past events on the Past tab', async () => {
    const { user } = renderWithProviders(<EventsPage />, { route: '/events', path: '/events' });
    await screen.findByRole('link', { name: 'Exam study session' });
    await user.click(screen.getByRole('radio', { name: 'Past' }));
    expect(await screen.findByRole('radio', { name: 'Past' })).toHaveAttribute('data-state', 'on');
    await vi.waitFor(() =>
      expect(screen.queryByRole('link', { name: 'Exam study session' })).not.toBeInTheDocument(),
    );
  });

  it('shows chapter planners what their members said, as totals', async () => {
    const { user } = renderWithProviders(<EventsPage />, {
      route: '/events',
      path: '/events',
      persona: 'chapter_chairman',
    });
    const summary = await screen.findByText('Your audience: Sveta Sofia Chapter');
    expect(
      screen.getByText(/of \d+ members answered the onboarding questions/),
    ).toBeInTheDocument();
    await user.click(summary);
    expect(screen.getByRole('heading', { level: 3, name: 'Top interests' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: 'Age bands' })).toBeInTheDocument();
  });

  it('shows no audience panel to members who do not plan events', async () => {
    renderWithProviders(<EventsPage />, { route: '/events', path: '/events' });
    await screen.findByRole('link', { name: 'Exam study session' });
    expect(screen.queryByText(/Your audience/)).not.toBeInTheDocument();
  });

  it('has no axe violations', async () => {
    const { container } = renderWithProviders(<EventsPage />, {
      route: '/events',
      path: '/events',
    });
    await screen.findByRole('link', { name: 'Exam study session' });
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
  });
});

describe('EventDetailPage', () => {
  it('changes the reply and confirms it', async () => {
    expect(myRsvp('ev-ch1-meeting-next')).toBe('going');
    const { user } = renderDetail('ev-ch1-meeting-next');
    const going = await screen.findByRole('button', { name: 'Going' });
    expect(going).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'Maybe' }));
    expect(await screen.findByText('Reply saved: Maybe')).toBeInTheDocument();
    expect(myRsvp('ev-ch1-meeting-next')).toBe('maybe');
    expect(screen.getByRole('button', { name: 'Maybe' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('lets a member going bring guests within the limit, and says so (M2j.4)', async () => {
    const event = db.get('events', 'ev-ch1-meeting-next');
    if (!event) throw new Error('seed event missing');
    // the seed meeting is a closed work: only a public ceremony has guests (owner 2026-12-28)
    db.upsert('events', { ...event, kind: 'public_ceremony', guestsAllowed: 2 });
    const { user } = renderDetail('ev-ch1-meeting-next');
    const group = await screen.findByRole('group', { name: 'Guests coming with me' });
    expect(within(group).getByRole('button', { name: 'One guest fewer' })).toBeDisabled();
    await user.click(within(group).getByRole('button', { name: 'One guest more' }));
    expect(await screen.findByText('You are bringing 1 guest.')).toBeInTheDocument();
    await user.click(within(group).getByRole('button', { name: 'One guest more' }));
    expect(await screen.findByText('Going, plus 2 guests')).toBeInTheDocument();
    expect(within(group).getByRole('button', { name: 'One guest more' })).toBeDisabled();
    const stored = db.find('rsvps', (r) => r.eventId === event.id && r.userId === MEMBER)[0];
    expect(stored?.guests).toBe(2);
  });

  it('offers no guests on an event that allows none (M2j.4)', async () => {
    renderDetail('ev-ch1-meeting-next');
    await screen.findByRole('button', { name: 'Going' });
    expect(screen.queryByRole('group', { name: 'Guests coming with me' })).not.toBeInTheDocument();
  });

  it('offers no guests at a closed work or a rehearsal, whatever an old limit says (owner 2026-12-28)', async () => {
    const event = db.get('events', 'ev-ch1-meeting-next');
    if (!event) throw new Error('seed event missing');
    db.upsert('events', { ...event, kind: 'rehearsal', guestsAllowed: 2 });
    renderDetail('ev-ch1-meeting-next');
    await screen.findByRole('button', { name: 'Going' });
    expect(screen.queryByRole('group', { name: 'Guests coming with me' })).not.toBeInTheDocument();
  });

  it('shows organisers going, guests and the places they take (M2j.4)', async () => {
    const event = db.get('events', 'ev-ch1-meeting-next');
    const mine = db.find(
      'rsvps',
      (r) => r.eventId === 'ev-ch1-meeting-next' && r.userId === MEMBER,
    )[0];
    if (!event || !mine) throw new Error('seed missing');
    db.upsert('events', { ...event, kind: 'public_ceremony', guestsAllowed: 3 });
    db.upsert('rsvps', { ...mine, guests: 2 });
    const going = db.find('rsvps', (r) => r.eventId === event.id && r.status === 'going').length;
    renderWithProviders(<EventDetailPage />, {
      route: `/events/${event.id}`,
      path: '/events/:eventId',
      persona: 'chapter_chairman',
    });
    expect(
      await screen.findByText(`${going} going, 2 guests: ${going + 2} places`),
    ).toBeInTheDocument();
  });

  it('lists who is coming when the event shares participants', async () => {
    renderDetail('ev-ch1-meeting-next');
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Who is coming' }),
    ).toBeInTheDocument();
  });

  it('disables "Going" on a full event and explains why', async () => {
    renderDetail('ev-ch1-bowling');
    expect(await screen.findByRole('button', { name: 'Going' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Maybe' })).toBeEnabled();
    expect(screen.getByText(/This event is full/)).toBeInTheDocument();
  });

  it('replaces the buttons with the reason once registration has closed', async () => {
    renderDetail('ev-ch1-study-session');
    expect(await screen.findByText('Registration for this event has closed.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Going' })).not.toBeInTheDocument();
  });

  it('shows the cancellation and no reply or calendar actions', async () => {
    renderDetail('ev-ch1-hike-cancelled');
    expect(await screen.findByText('This event has been cancelled')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Will you attend?' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add to calendar' })).not.toBeInTheDocument();
  });

  it('gives parents the event without a reply panel', async () => {
    renderDetail('ev-ch1-meeting-next', 'parent');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Working meeting: public speaking' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Will you attend?' })).not.toBeInTheDocument();
  });

  it('says the kind of event and who may come (owner follow-ups 2026-12-28)', async () => {
    renderDetail('ev-ch1-meeting-next');
    expect(await screen.findByText('Closed work')).toBeInTheDocument();
    expect(
      screen.getByText('A degree or ritual work: members only, no guests.'),
    ).toBeInTheDocument();
  });

  it('has no axe violations', async () => {
    const { container } = renderDetail('ev-ch1-meeting-next');
    await screen.findByRole('heading', { level: 2, name: 'Who is coming' });
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
  });
});

describe('EventsPage obligatory days panel', () => {
  it('shows the panel on the Upcoming tab only', async () => {
    const { user } = renderWithProviders(<EventsPage />, { route: '/events', path: '/events' });
    await screen.findByRole('link', { name: 'Exam study session' });
    expect(screen.getByRole('button', { name: 'The seven obligatory days' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    await user.click(screen.getByRole('radio', { name: 'Past' }));
    await vi.waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'The seven obligatory days' }),
      ).not.toBeInTheDocument(),
    );
  });
});

describe('past events with photos (demo data)', () => {
  it('groups the Past tab by year, newest first, with the cover count on cards', async () => {
    const { user } = renderWithProviders(<EventsPage />, { route: '/events', path: '/events' });
    await screen.findByRole('link', { name: 'Exam study session' });
    await user.click(screen.getByRole('radio', { name: 'Past' }));
    const founders = await screen.findByRole('link', { name: 'Founders’ Day gathering' });
    const years = screen
      .getAllByRole('heading', { level: 2 })
      .map((h) => h.textContent ?? '')
      .filter((text) => /^\d{4}$/.test(text));
    expect(years).toEqual([...years].sort().reverse());
    expect(years).toContain('2026');
    expect(years).toContain('2021');
    expect(
      within(founders.closest('article') as HTMLElement).getByText('3 photos'),
    ).toBeInTheDocument();
  });

  it('shows month and year with the approximate-date note for an assumed day', async () => {
    const { user } = renderWithProviders(<EventsPage />, { route: '/events', path: '/events' });
    await screen.findByRole('link', { name: 'Exam study session' });
    await user.click(screen.getByRole('radio', { name: 'Past' }));
    const card = (await screen.findByRole('link', { name: 'December chapter evening' })).closest(
      'article',
    ) as HTMLElement;
    expect(card).toHaveTextContent('December 2023 · Approximate date');
    expect(within(card).queryByText(/\d{2}:\d{2}/)).not.toBeInTheDocument();
  });

  it('shows the gallery and the approximate-date note on the detail page', async () => {
    const { container } = renderDetail('ev-past-2021-leadership');
    expect(
      await screen.findByRole('heading', { name: 'Spring leadership weekend' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Approximate date: only the month is known.')).toBeInTheDocument();
    expect(screen.getByText('March 2021')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^Open photo \d of 4$/ })).toHaveLength(4);
    expect(screen.queryByRole('button', { name: 'Add to calendar' })).not.toBeInTheDocument();
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
  });

  it('shows no gallery for an event without photos', async () => {
    const event = db.find('events', (e) => e.id === 'ev-past-2021-installation')[0];
    db.upsert('events', { ...event!, photos: [], photoCount: 0 });
    renderDetail('ev-past-2021-installation');
    await screen.findByRole('heading', { name: 'Installation of officers' });
    expect(screen.queryByRole('heading', { name: 'Photos' })).not.toBeInTheDocument();
  });
});

describe('EventsPage chapter filter', () => {
  it('filters the Past tab by chapter and by national events, and reads the chapter from the URL', async () => {
    const { user } = renderWithProviders(<EventsPage />, {
      route: '/events?tab=past',
      path: '/events',
    });
    await screen.findByRole('link', { name: 'Park clean-up morning' });
    expect(screen.getByRole('link', { name: 'Founders’ Day gathering' })).toBeInTheDocument();
    const select = screen.getByRole('combobox', { name: 'Chapter' });
    await vi.waitFor(() => expect(select).toBeEnabled());
    await user.click(select);
    expect(screen.getByRole('option', { name: 'All chapters' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'National' })).toBeInTheDocument();
    await user.click(screen.getByRole('option', { name: 'Sveta Sofia Chapter' }));
    await vi.waitFor(() =>
      expect(
        screen.queryByRole('link', { name: 'Founders’ Day gathering' }),
      ).not.toBeInTheDocument(),
    );
    expect(screen.getByRole('link', { name: 'Park clean-up morning' })).toBeInTheDocument();
    await user.click(screen.getByRole('combobox', { name: 'Chapter' }));
    await user.click(screen.getByRole('option', { name: 'National' }));
    await vi.waitFor(() =>
      expect(screen.queryByRole('link', { name: 'Park clean-up morning' })).not.toBeInTheDocument(),
    );
    expect(screen.getByRole('link', { name: 'Youth leadership conference' })).toBeInTheDocument();
  });

  it('applies a chapter from the URL to the Upcoming tab', async () => {
    renderWithProviders(<EventsPage />, { route: '/events?chapter=national', path: '/events' });
    expect(await screen.findByRole('combobox', { name: 'Chapter' })).toHaveTextContent('National');
    await screen.findAllByRole('link');
    expect(screen.queryByRole('link', { name: 'Exam study session' })).not.toBeInTheDocument();
  });
});
