import { describe, expect, it } from 'vitest';

import {
  axeViolations,
  renderWithProviders,
  screen,
  summarizeViolations,
  waitFor,
  within,
} from '@/test';

import EnquiriesPage from './EnquiriesPage';

const open = (options: Parameters<typeof renderWithProviders>[1]) =>
  renderWithProviders(<EnquiriesPage />, { path: '/enquiries', route: '/enquiries', ...options });

describe('EnquiriesPage', () => {
  it("lists the Chairman's new enquiries with their number, accessibly", async () => {
    const { container } = open({ persona: 'chapter_chairman' });
    const table = await screen.findByRole('table', { name: 'Enquiries from the website' });
    expect(within(table).getByText('Kamen Primerov')).toBeVisible();
    expect(within(table).getByText('Waiting for 4 days')).toBeVisible();
    expect(within(table).queryByText('Vera Primerova')).not.toBeInTheDocument();
    expect(within(table).queryByText('Ralitsa Primerova')).not.toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /New\s*2/ })).toBeChecked();
    expect(screen.queryByRole('combobox', { name: 'Chapter' })).not.toBeInTheDocument();
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
  });

  it('switches to the answered ones', async () => {
    const { user } = open({ persona: 'chapter_chairman' });
    await screen.findByRole('table');
    await user.click(screen.getByRole('radio', { name: 'Answered' }));
    expect(await screen.findByText('Ralitsa Primerova')).toBeVisible();
    await waitFor(() => expect(screen.queryByText('Kamen Primerov')).not.toBeInTheDocument());
  });

  it('lets a national holder filter by chapter, in Bulgarian', async () => {
    const { container } = open({
      grants: { roles: [{ role: 'nat_sec', scope: { level: 'national' } }] },
      lang: 'bg',
    });
    expect(await screen.findByText('Vera Primerova')).toBeVisible();
    expect(screen.getByText('Без избрана обител')).toBeVisible();
    expect(screen.getByRole('combobox', { name: 'Обител' })).toBeVisible();
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
  });

  it('keeps the chapter from the address', async () => {
    open({ persona: 'sysadmin', route: '/enquiries?chapter=ch-2' });
    expect(await screen.findByText('Vera Primerova')).toBeVisible();
    expect(screen.queryByText('Kamen Primerov')).not.toBeInTheDocument();
  });

  it('shows an error, not the list, to someone without the permission', async () => {
    open({ persona: 'active_member' });
    expect(await screen.findByText("You don't have access to this page")).toBeVisible();
    expect(screen.queryByText('Kamen Primerov')).not.toBeInTheDocument();
  });
});
