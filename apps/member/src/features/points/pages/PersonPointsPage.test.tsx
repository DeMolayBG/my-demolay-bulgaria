import { describe, expect, it } from 'vitest';

import { db } from '@/data/store';
import {
  axeViolations,
  renderWithProviders,
  screen,
  summarizeViolations,
  within,
  type RenderWithProvidersOptions,
} from '@/test';

import { officeHolder, plainBrother, recordLogistics, subjectOfUser } from '../lib/pointsTesting';
import PersonPointsPage from './PersonPointsPage';

function renderPerson(route: string, options: RenderWithProvidersOptions = {}) {
  return renderWithProviders(<PersonPointsPage />, {
    route,
    path: route.startsWith('/points/') ? '/points/:personId' : '/points',
    ...options,
  });
}

const nameOf = (userId: string) => db.get('members', userId)?.displayName.en ?? userId;

describe('PersonPointsPage', () => {
  it('shows a brother his points, the formula and every entry with its reason', async () => {
    await recordLogistics('u-member', 'Carried the banners');
    const { container } = renderPerson('/points');
    expect(await screen.findByRole('heading', { name: 'My points' })).toBeInTheDocument();
    expect(screen.getByText('Official 0 × 2 + unofficial 10 = 10')).toBeInTheDocument();
    const history = screen.getByRole('table', { name: 'Points entries' });
    expect(within(history).getByText('Carried the banners')).toBeInTheDocument();
    expect(within(history).getByText('Recorded · Scribe')).toBeInTheDocument();
    expect(within(history).getByText('+10')).toBeInTheDocument();
    expect(within(history).queryByRole('button', { name: /Reverse/ })).not.toBeInTheDocument();
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
  });

  it('opens another brother of the chapter, reasons included', async () => {
    const b = plainBrother();
    await recordLogistics(b, 'Set up the hall');
    renderPerson(`/points/${subjectOfUser(b)}`);
    expect(
      await screen.findByRole('heading', { name: `Points of ${nameOf(b)}` }),
    ).toBeInTheDocument();
    expect(screen.getByText('Set up the hall')).toBeInTheDocument();
  });

  it("shows a parent the child's points", async () => {
    await recordLogistics('u-member');
    const { container } = renderPerson('/points', { persona: 'parent' });
    expect(
      await screen.findByRole('heading', { name: `Points of ${nameOf('u-member')}` }),
    ).toBeInTheDocument();
    expect(screen.getByText('Set up the hall')).toBeInTheDocument();
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
  });

  it("opens a child's page from the parent's link (an account id)", async () => {
    await recordLogistics('u-member');
    renderPerson('/points/u-member', { persona: 'parent' });
    expect(
      await screen.findByRole('heading', { name: `Points of ${nameOf('u-member')}` }),
    ).toBeInTheDocument();
    expect(screen.getByText('Official 0 × 2 + unofficial 10 = 10')).toBeInTheDocument();
  });

  it('lets one of the four (the Scribe) reverse an award in an open month, with a reason', async () => {
    const b = plainBrother();
    await recordLogistics(b);
    expect(officeHolder('scribe')).toBe('u-officer');
    const { user } = renderPerson(`/points/${subjectOfUser(b)}`, { persona: 'chapter_secretary' });
    await user.click(await screen.findByRole('button', { name: /Reverse the entry of/ }));
    await user.type(screen.getByLabelText('Reason for the reversal'), 'Recorded twice by mistake');
    await user.click(screen.getByRole('button', { name: 'Reverse' }));
    expect(await screen.findByText('Entry reversed.')).toBeInTheDocument();
    expect(await screen.findByText('Reversed')).toBeInTheDocument();
  });
});
