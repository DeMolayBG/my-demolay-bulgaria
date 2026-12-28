import userEvent from '@testing-library/user-event';
import { Route, Routes, useLocation } from 'react-router';
import { describe, expect, it } from 'vitest';

import { DEMO_USER_IDS } from '@/data/mock/seed/demoAccounts';
import { db } from '@/data/store';
import {
  axeViolations,
  renderWithProviders,
  screen,
  summarizeViolations,
  waitFor,
  within,
} from '@/test';

import { ShowTourAgain } from './components/ShowTourAgain';
import { TourProvider } from './TourProvider';

function Page() {
  const { pathname } = useLocation();
  return (
    <>
      <p>{`at ${pathname}`}</p>
      <ShowTourAgain />
    </>
  );
}

function renderTour(persona: 'active_member' | 'sysadmin' | 'parent', route = '/') {
  return renderWithProviders(
    <TourProvider>
      <Routes>
        <Route path="*" element={<Page />} />
      </Routes>
    </TourProvider>,
    { route, persona },
  );
}

const seenKeys = (userId: string) => db.get('toursSeen', userId)?.keys ?? [];
const panel = () => screen.getByRole('dialog');
const title = () => within(panel()).getByRole('heading', { level: 2 }).textContent;

describe('TourProvider', () => {
  it('opens the member tour as a side panel over the first card screen', async () => {
    renderTour('active_member');
    expect(await screen.findByRole('dialog')).toHaveAttribute('aria-modal', 'false');
    expect(screen.getByTestId('tour-progress')).toHaveTextContent(/^1 \/ \d+$/);
    expect(title()).toBe('News');
    expect(await screen.findByText('at /news')).toBeInTheDocument();
    // Only Back and Next (and the close button): no Skip, no separate Open.
    expect(within(panel()).queryByRole('button', { name: 'Skip' })).not.toBeInTheDocument();
    expect(within(panel()).queryByRole('button', { name: 'Open' })).not.toBeInTheDocument();
    expect(within(panel()).getByRole('button', { name: 'Back' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('Next opens the next card screen and Back the previous one, marking nothing', async () => {
    const user = userEvent.setup();
    renderTour('active_member');
    await screen.findByText('at /news');
    await user.click(within(panel()).getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('at /events')).toBeInTheDocument();
    expect(screen.getByTestId('tour-progress')).toHaveTextContent(/^2 \/ \d+$/);
    expect(title()).toBe('Calendar and your own events');
    await user.click(within(panel()).getByRole('button', { name: 'Back' }));
    expect(await screen.findByText('at /news')).toBeInTheDocument();
    expect(screen.getByTestId('tour-progress')).toHaveTextContent(/^1 \/ \d+$/);
    expect(seenKeys(DEMO_USER_IDS.active_member)).toEqual([]);
  });

  it('opening by itself over another page (an email link, a reload) keeps that page until Next', async () => {
    const user = userEvent.setup();
    renderTour('active_member', '/events/ev-1');
    await screen.findByRole('dialog');
    expect(title()).toBe('News');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.getByText('at /events/ev-1')).toBeInTheDocument();
    await user.click(within(panel()).getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('at /events')).toBeInTheDocument();
  });

  it('the arrow keys go forward and back while focus is in the panel', async () => {
    const user = userEvent.setup();
    renderTour('active_member');
    await screen.findByText('at /news');
    expect(within(panel()).getByRole('heading', { level: 2 })).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(await screen.findByText('at /events')).toBeInTheDocument();
    await user.keyboard('{ArrowLeft}');
    expect(await screen.findByText('at /news')).toBeInTheDocument();
  });

  it('Done on the last card marks the shown sets seen and leaves its screen open', async () => {
    const user = userEvent.setup();
    renderTour('active_member');
    await screen.findByRole('dialog');
    for (let i = 0; i < 30; i += 1) {
      const next = within(panel()).queryByRole('button', { name: 'Next' });
      if (!next) break;
      await user.click(next);
    }
    expect(title()).toBe('Your profile');
    await user.click(within(panel()).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByText('at /profile')).toBeInTheDocument();
    // the home-screen steps are the install guide now, not a card
    await waitFor(() => expect(seenKeys(DEMO_USER_IDS.active_member)).toEqual(['member']));
  });

  it('the close button and Escape close the tour and mark nothing', async () => {
    const user = userEvent.setup();
    renderTour('active_member');
    await screen.findByRole('dialog');
    await user.click(within(panel()).getByRole('button', { name: 'Close the tour' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(seenKeys(DEMO_USER_IDS.active_member)).toEqual([]);

    await user.click(screen.getByRole('button', { name: 'Show the tour again' }));
    await screen.findByRole('dialog');
    within(panel()).getByRole('heading', { level: 2 }).focus();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(seenKeys(DEMO_USER_IDS.active_member)).toEqual([]);
  });

  it('leaves the page usable and passes the axe checks while open', async () => {
    const { container } = renderTour('active_member');
    await screen.findByText('at /news');
    // non-modal: the page behind is not hidden from assistive technology
    expect(screen.getByRole('button', { name: 'Show the tour again' })).toBeVisible();
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
  });

  it('never opens over the first sign-in wizard or the questionnaire', async () => {
    renderTour('active_member', '/welcome');
    expect(await screen.findByText('at /welcome')).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('waits until the questionnaire is answered or skipped', async () => {
    db.remove('onboarding', DEMO_USER_IDS.active_member);
    renderTour('active_member');
    expect(await screen.findByText('at /')).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('Show the tour again forgets what was seen and opens it at once', async () => {
    const user = userEvent.setup();
    renderTour('parent');
    await screen.findByRole('dialog');
    for (let i = 0; i < 30; i += 1) {
      const next = within(panel()).queryByRole('button', { name: 'Next' });
      if (!next) break;
      await user.click(next);
    }
    await user.click(within(panel()).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Show the tour again' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(title()).toBe('News');
    expect(await screen.findByText('at /news')).toBeInTheDocument();
  });

  it('shows an administrator the admin cards', async () => {
    const user = userEvent.setup();
    renderTour('sysadmin');
    await screen.findByRole('dialog');
    const titles: string[] = [];
    for (let i = 0; i < 30; i += 1) {
      titles.push(title() ?? '');
      const next = within(panel()).queryByRole('button', { name: 'Next' });
      if (!next) break;
      await user.click(next);
    }
    expect(titles).toEqual(
      expect.arrayContaining(['Admin console', 'Roles and mappings', 'Audit log']),
    );
  });
});
