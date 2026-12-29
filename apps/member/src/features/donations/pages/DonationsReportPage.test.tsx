import { describe, expect, it } from 'vitest';

import { auditEntries } from '@/data/mock/testing';

import { db } from '@/data/store';
import {
  axeViolations,
  renderWithProviders,
  screen,
  summarizeViolations,
  waitFor,
  within,
} from '@/test';

import DonationsReportPage from './DonationsReportPage';

describe('DonationsReportPage', () => {
  it('shows the totals by kind and month, and names only the donors who chose it', async () => {
    const { container } = renderWithProviders(<DonationsReportPage />, {
      route: '/donate/report',
      path: '/donate/report',
      persona: 'sysadmin',
    });
    expect(
      await screen.findByRole('heading', { name: 'Donation totals', level: 1 }),
    ).toBeInTheDocument();
    expect(await screen.findByText('€70.00 · 2 donations')).toBeInTheDocument();
    expect(screen.getByText('€90.00 · 2 donors')).toBeInTheDocument();
    expect(screen.getByText('1 monthly donation active now, €10.00 a month')).toBeInTheDocument();
    expect(screen.getByText('1 bank transfer, €50.00')).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Donations per month, newest first' });
    expect(within(table).getAllByRole('row').length).toBeGreaterThan(12);
    const named = screen.getByRole('table', { name: 'Named donors, largest total first' });
    const parent = db.get('members', 'u-parent')?.displayName.en ?? '';
    const member = db.get('members', 'u-member')?.displayName.en ?? '';
    expect(within(named).getByText(parent)).toBeInTheDocument();
    expect(container.textContent).not.toContain(member);
    // the sysadmin records transfers and sees the campaigns link
    expect(screen.getByRole('button', { name: 'Record a bank transfer' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Campaigns' })).toBeInTheDocument();
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
  });

  it('records a bank transfer after a check step; it counts and the donor is thanked', async () => {
    const { user } = renderWithProviders(<DonationsReportPage />, {
      route: '/donate/report',
      path: '/donate/report',
      persona: 'sysadmin',
    });
    await user.click(await screen.findByRole('button', { name: 'Record a bank transfer' }));
    const dialog = await screen.findByRole('dialog', { name: 'Record a bank transfer donation' });
    await user.click(within(dialog).getByRole('button', { name: 'Check' }));
    expect(within(dialog).getByText('Choose the donor.')).toBeInTheDocument();
    const parent = db.get('members', 'u-parent')?.displayName.en ?? '';
    await user.type(
      within(dialog).getByRole('textbox', { name: 'Search by name or DeM ID' }),
      parent.slice(0, 5),
    );
    await user.click(await within(dialog).findByRole('button', { name: new RegExp(parent) }));
    await user.type(within(dialog).getByRole('textbox', { name: 'Amount in EUR' }), '12,50');
    await user.type(within(dialog).getByRole('textbox', { name: 'Bank reference' }), 'BANK-UI-1');
    await user.click(within(dialog).getByRole('button', { name: 'Check' }));
    expect(await within(dialog).findByText(/€12\.50 from/)).toBeInTheDocument();
    expect(auditEntries('donation.transfer_recorded')).toHaveLength(0);
    await user.click(within(dialog).getByRole('button', { name: 'Record' }));
    await waitFor(() => expect(auditEntries('donation.transfer_recorded')).toHaveLength(1));
    expect(await screen.findByText('2 bank transfers, €62.50')).toBeInTheDocument();
    expect(
      db
        .list('notifications')
        .some(
          (n) =>
            n.userId === 'u-parent' &&
            n.title.kind === 'key' &&
            n.title.key === 'donationsDb.notifications.thanksReceiptParent.title',
        ),
    ).toBe(true);
  });
});
