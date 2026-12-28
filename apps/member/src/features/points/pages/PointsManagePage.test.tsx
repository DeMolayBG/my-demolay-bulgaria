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

import { plainBrother, setPointsEnabled } from '../lib/pointsTesting';
import PointsManagePage from './PointsManagePage';

function renderConsole(options: RenderWithProvidersOptions = {}) {
  const { route = '/chapter/points/manage', ...rest } = options;
  setPointsEnabled(true);
  return renderWithProviders(<PointsManagePage />, {
    route,
    path: '/chapter/points/manage',
    persona: 'chapter_secretary',
    ...rest,
  });
}

const nameOf = (userId: string) => db.get('members', userId)?.displayName.en ?? userId;

/** Makes the Scribe persona (u-officer) the Master Councilor of ch-1 too. */
function officerIsMc() {
  const term = db.get('officeTerms', 'term-ch-1-mc');
  if (!term) throw new Error('no MC term in the seed');
  db.upsert('officeTerms', { ...term, userId: 'u-officer' });
}

describe('PointsManagePage', () => {
  it('tells a plain brother the console is for the officers', async () => {
    const { container } = renderConsole({ persona: 'active_member' });
    expect(await screen.findByText('Only for the officers')).toBeInTheDocument();
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
  });

  it('says the points are off while the switch is off', async () => {
    renderWithProviders(<PointsManagePage />, { persona: 'chapter_secretary' });
    expect(await screen.findByText("Brothers' points are not on yet")).toBeInTheDocument();
  });

  it('lets the Scribe record an activity for a brother, with the reason warning', async () => {
    const b = plainBrother();
    const { user, container } = renderConsole();
    expect(await screen.findByText('You act as: Scribe')).toBeInTheDocument();
    expect(screen.getAllByText(/Every brother reads the reason/).length).toBeGreaterThan(0);
    expect(screen.queryByText("Master Councilor's discretion")).not.toBeInTheDocument();
    const form = screen.getByRole('heading', { name: 'Record an activity' }).closest('section');
    const scope = within(form as HTMLElement);
    await user.selectOptions(scope.getByLabelText('Brother'), nameOf(b));
    await user.selectOptions(
      scope.getByLabelText('Activity'),
      'Logistics help (preparing the hall, materials) (10)',
    );
    await user.type(scope.getByLabelText('Reason'), 'Set up the hall');
    await user.click(scope.getByRole('button', { name: 'Record' }));
    expect(await screen.findByText('Points recorded.')).toBeInTheDocument();
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
  });

  it('refuses a record for himself with the reason from the server', async () => {
    const { user } = renderConsole();
    const form = (await screen.findByRole('heading', { name: 'Record an activity' })).closest(
      'section',
    );
    const scope = within(form as HTMLElement);
    await user.selectOptions(scope.getByLabelText('Brother'), nameOf('u-officer'));
    await user.selectOptions(
      scope.getByLabelText('Activity'),
      'Logistics help (preparing the hall, materials) (10)',
    );
    await user.type(scope.getByLabelText('Reason'), 'Set up the hall');
    await user.click(scope.getByRole('button', { name: 'Record' }));
    expect(
      await scope.findByText(
        'You can\u2019t give points to yourself or decide on your own points.',
      ),
    ).toBeInTheDocument();
  });

  it('sends an exceptional credit to the four, each seat waiting for its vote', async () => {
    const b = plainBrother();
    const { user, container } = renderConsole({ route: '/chapter/points/manage?tab=proposals' });
    const form = (
      await screen.findByRole('heading', { name: 'Propose exceptional credit' })
    ).closest('section');
    const scope = within(form as HTMLElement);
    await user.selectOptions(scope.getByLabelText('Brother'), nameOf(b));
    await user.type(scope.getByLabelText('Points (1–50)'), '40');
    await user.type(scope.getByLabelText('Reason'), 'Led the charity week');
    await user.click(scope.getByRole('button', { name: 'Propose' }));
    expect(await screen.findByText('Proposal sent to the four.')).toBeInTheDocument();
    const votes = await screen.findByRole('list', { name: 'Votes' });
    expect(
      within(votes)
        .getByText(/Scribe/)
        .closest('li'),
    ).toHaveTextContent('Approved');
    expect(within(votes).getAllByText(/Waiting/)).toHaveLength(3);
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
  });

  it('shows the months and the inactive list to the officers', async () => {
    const { user } = renderConsole({ route: '/chapter/points/manage?tab=close' });
    expect(await screen.findByText('Months of the term')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Inactive' }));
    expect(await screen.findByText('Brothers not seen for six weeks')).toBeInTheDocument();
  });

  it('lets the MC award at his discretion and plan the week', async () => {
    officerIsMc();
    const b = plainBrother();
    const { user, container } = renderConsole();
    const discretion = (
      await screen.findByRole('heading', { name: "Master Councilor's discretion" })
    ).closest('section');
    const scope = within(discretion as HTMLElement);
    await user.selectOptions(scope.getByLabelText('Brother'), nameOf(b));
    await user.type(scope.getByLabelText('Points (1–30)'), '15');
    await user.type(scope.getByLabelText('Reason'), 'Helped a new brother');
    await user.click(scope.getByRole('button', { name: 'Award' }));
    expect(await screen.findByText('Points awarded.')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Week plan' }));
    await user.click(await screen.findByRole('button', { name: 'Add a tactic' }));
    await user.type(screen.getByLabelText('Tactic 1'), 'Call every inactive brother');
    await user.click(screen.getByRole('button', { name: 'Save the plan' }));
    expect(await screen.findByText('Plan saved.')).toBeInTheDocument();
    expect(await screen.findByText('Carried out: 0%')).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Lead and lag measures' })).toBeInTheDocument();
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
  });
});
