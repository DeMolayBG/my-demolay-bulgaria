import { describe, expect, it, vi } from 'vitest';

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

import DonationCampaignsPage from './DonationCampaignsPage';

vi.mock('@/features/treasury/lib/download', () => ({ downloadBlob: vi.fn() }));

function renderCampaigns(persona: 'sysadmin' | 'national_coordinator' = 'sysadmin') {
  return renderWithProviders(<DonationCampaignsPage />, {
    route: '/donate/campaigns',
    path: '/donate/campaigns',
    persona,
  });
}

function consent(userId: string) {
  db.upsert('donationCampaignConsents', {
    id: `dcc-${userId}`,
    userId,
    version: '2026-12',
    granted: true,
    givenAt: '2026-12-20T10:00:00.000Z',
  });
}

describe('DonationCampaignsPage', () => {
  it('stays off until a system administrator switches it on', async () => {
    const { user, container } = renderCampaigns();
    expect(await screen.findByText('The campaign list is off')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Download CSV' })).not.toBeInTheDocument();
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Switch on' }));
    expect(await screen.findByRole('heading', { name: 'Filters' })).toBeInTheDocument();
    expect(db.get('appSettings', 'donation_campaigns_enabled')?.value).toBe('true');
  });

  it('lists the consenting people only, filters them and exports an audited CSV', async () => {
    db.upsert('appSettings', { id: 'donation_campaigns_enabled', value: 'true' });
    consent('u-parent');
    consent('u-officer');
    // a minor's consent row (which the app never collects) is still never listed
    consent('u-member');
    const { user, container } = renderCampaigns();
    const table = await screen.findByRole('table', {
      name: 'People who agreed to fundraising contact, by name',
    });
    const parent = db.get('members', 'u-parent')?.displayName.en ?? '';
    const member = db.get('members', 'u-member')?.displayName.en ?? '';
    expect(within(table).getByText(parent)).toBeInTheDocument();
    expect(container.textContent).not.toContain(member);
    expect(screen.getByRole('heading', { name: '2 people' })).toBeInTheDocument();

    await user.selectOptions(screen.getByRole('combobox', { name: 'Giving' }), 'monthly');
    expect(await screen.findByRole('heading', { name: '1 person' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Download CSV' }));
    await waitFor(() => expect(auditEntries('donation.campaign_exported')).toHaveLength(1));
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
  });

  it('is refused to anyone without the national reading right', async () => {
    renderCampaigns('national_coordinator');
    expect(await screen.findByText(/permission/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Switch on' })).not.toBeInTheDocument();
  });
});
