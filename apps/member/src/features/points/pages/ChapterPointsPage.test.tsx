import { afterEach, describe, expect, it, vi } from 'vitest';

import { db } from '@/data/store';
import {
  axeViolations,
  renderWithProviders,
  screen,
  summarizeViolations,
  within,
  type RenderWithProvidersOptions,
} from '@/test';

import { plainBrother, recordLogistics, setPointsEnabled } from '../lib/pointsTesting';
import ChapterPointsPage from './ChapterPointsPage';

function renderPage(options: RenderWithProvidersOptions = {}) {
  const { route = '/chapter/points', ...rest } = options;
  return renderWithProviders(<ChapterPointsPage />, {
    route,
    path: '/chapter/points',
    routes: [
      { path: '/points', element: <p>Own points page</p> },
      { path: '/points/:personId', element: <p>Brother page</p> },
      { path: '/chapter/points/manage', element: <p>Console page</p> },
    ],
    ...rest,
  });
}

const nameOf = (userId: string) => db.get('members', userId)?.displayName.en ?? userId;

describe('ChapterPointsPage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('says the points are not on yet while the switch is off', async () => {
    const { container } = renderPage();
    expect(await screen.findByText("Brothers' points are not on yet")).toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
  });

  it('lets a system administrator switch them on from the off state', async () => {
    const { user } = renderPage({ persona: 'sysadmin' });
    await user.click(await screen.findByRole('switch', { name: "Brothers' points are on" }));
    expect(await screen.findByText("Brothers' points are on.")).toBeInTheDocument();
  });

  it('shows every brother with his points, by name or most points first', async () => {
    const b = plainBrother();
    await recordLogistics(b);
    const { user, container } = renderPage();
    const table = await screen.findByRole('table', { name: "Brothers' points" });
    const row = within(table)
      .getByRole('link', { name: nameOf(b) })
      .closest('tr');
    expect(row).not.toBeNull();
    expect(within(row as HTMLElement).getAllByText('10').length).toBeGreaterThan(0);
    expect(screen.getByText(/Chapter total: 10/)).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Most points first' }));
    const first = within(table).getAllByRole('row')[1];
    expect(within(first as HTMLElement).getByRole('link', { name: nameOf(b) })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: "Officers' console" })).not.toBeInTheDocument();
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
  });

  it('shows the terms with their cycles', async () => {
    setPointsEnabled(true);
    const { container } = renderPage({ route: '/chapter/points?tab=terms' });
    expect(await screen.findByText('Weekly plan carried out')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Points per 12-week cycle' })).toBeInTheDocument();
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
  });

  it("never asks a plain brother's console, so he gets no refusal", async () => {
    setPointsEnabled(true);
    const { repositories } = await import('@/data/registry');
    const myRole = vi.spyOn(repositories.points, 'myRole');
    const consoleCall = vi.spyOn(repositories.points, 'console');
    renderPage();
    expect(await screen.findByRole('table', { name: "Brothers' points" })).toBeInTheDocument();
    await vi.waitFor(() => expect(myRole).toHaveBeenCalled());
    expect(consoleCall).not.toHaveBeenCalled();
    expect(screen.queryByRole('link', { name: "Officers' console" })).not.toBeInTheDocument();
  });

  it('gives the officers the way to the console', async () => {
    setPointsEnabled(true);
    renderPage({ persona: 'chapter_secretary' });
    expect(await screen.findByRole('link', { name: "Officers' console" })).toBeInTheDocument();
  });

  it('sends a parent to the child page', async () => {
    setPointsEnabled(true);
    renderPage({ persona: 'parent' });
    expect(await screen.findByText('Own points page')).toBeInTheDocument();
  });

  it('reads in Bulgarian', async () => {
    renderPage({ lang: 'bg' });
    expect(await screen.findByText('Точките на братята още не са включени')).toBeInTheDocument();
  });
});
