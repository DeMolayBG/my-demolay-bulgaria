import { describe, expect, it } from 'vitest';

import { axeViolations, renderWithProviders, screen, summarizeViolations, within } from '@/test';

import DonationsReportPage from './DonationsReportPage';

describe('DonationsReportPage', () => {
  it('shows the totals by kind and month, with counts and no names', async () => {
    const { container } = renderWithProviders(<DonationsReportPage />, {
      route: '/donate/report',
      path: '/donate/report',
      persona: 'sysadmin',
    });
    expect(
      await screen.findByRole('heading', { name: 'Donation totals', level: 1 }),
    ).toBeInTheDocument();
    expect(await screen.findByText('€20.00 · 1 donation')).toBeInTheDocument();
    expect(screen.getByText('€40.00 · 2 donors')).toBeInTheDocument();
    expect(screen.getByText('1 monthly donation active now, €10.00 a month')).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Donations per month, newest first' });
    expect(within(table).getAllByRole('row').length).toBeGreaterThan(12);
    expect(container.textContent).not.toMatch(/Parent|Member Demo/);
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
  });
});
