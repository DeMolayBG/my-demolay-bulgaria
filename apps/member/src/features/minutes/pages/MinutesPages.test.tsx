import { describe, expect, it } from 'vitest';

import type { DemoPersonaId } from '@/domain';
import { axeViolations, renderWithProviders, screen, summarizeViolations, within } from '@/test';

import MinutesListPage from './MinutesListPage';
import MinutesReadPage from './MinutesReadPage';

function renderList(persona: DemoPersonaId, lang: 'en' | 'bg' = 'en') {
  return renderWithProviders(<MinutesListPage />, {
    route: '/minutes',
    path: '/minutes',
    persona,
    lang,
  });
}

function renderRead(persona: DemoPersonaId, id: string, query = '') {
  return renderWithProviders(<MinutesReadPage />, {
    route: `/minutes/${id}${query}`,
    path: '/minutes/:minutesId',
    persona,
  });
}

describe('MinutesListPage', () => {
  it('lists the minutes for the Scribe and points to the open draft', async () => {
    const { container } = renderList('chapter_secretary');
    const table = await screen.findByRole('table', { name: 'Minutes of the chapter' });
    expect(within(table).getAllByText('Approved').length).toBe(3);
    expect(await screen.findByRole('link', { name: 'Edit' })).toBeVisible();
    expect(screen.getByText(/There is an open draft/)).toBeVisible();
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
  });

  it('shows a member the list without drafting actions, in Bulgarian', async () => {
    const { container } = renderList('active_member', 'bg');
    await screen.findByRole('table');
    expect(screen.queryByRole('link', { name: /Нов протокол|Редактирай/ })).not.toBeInTheDocument();
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
  });
});

describe('MinutesReadPage', () => {
  it('shows a member approved minutes with the ballot and no approval actions', async () => {
    const { container } = renderRead('active_member', 'min-ch1-3');
    expect(await screen.findByRole('heading', { name: 'Officer decisions' })).toBeVisible();
    expect(screen.queryByText('Only the counts are shown to you.')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reopen' })).not.toBeInTheDocument();
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
  });

  it('does not offer the drafter approval of their own minutes', async () => {
    renderRead('chapter_secretary', 'min-ch1-4');
    expect(await screen.findByText('Waiting for approval')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
  });

  it('refuses to submit a draft with missing parts', async () => {
    const { user } = renderRead('chapter_secretary', 'min-ch1-5');
    await user.click(await screen.findByRole('button', { name: 'Submit for approval' }));
    expect(
      await screen.findByText('Fill in every required part before you submit the minutes.'),
    ).toBeVisible();
  });

  it('opens the editor for a draft', async () => {
    const { container } = renderRead('chapter_secretary', 'min-ch1-5', '?edit=1');
    expect(await screen.findByRole('button', { name: 'Save draft' })).toBeVisible();
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
  });

  it('hides approval from the Chairman while the MC seat is filled', async () => {
    renderRead('chapter_chairman', 'min-ch1-4');
    expect(await screen.findByText('Waiting for approval')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
  });

  it('lets the national administrator return submitted minutes with a note', async () => {
    const { user } = renderRead('sysadmin', 'min-ch1-4');
    await user.click(await screen.findByRole('button', { name: 'Return for changes' }));
    const dialog = await screen.findByRole('dialog', { name: 'Return the minutes' });
    await user.type(
      within(dialog).getByRole('textbox', { name: /What to change/ }),
      'Add the treasurer report.',
    );
    expect(summarizeViolations(await axeViolations(dialog))).toEqual([]);
    await user.click(within(dialog).getByRole('button', { name: 'Return for changes' }));
    expect(await screen.findByText('Minutes returned.')).toBeVisible();
  });
});
