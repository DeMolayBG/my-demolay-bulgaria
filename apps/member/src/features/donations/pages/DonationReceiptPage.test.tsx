import { describe, expect, it } from 'vitest';

import { axeViolations, renderWithProviders, screen, summarizeViolations } from '@/test';

import DonationReceiptPage from './DonationReceiptPage';

function renderReceipt(paymentId: string, persona: 'parent' | 'sysadmin' = 'parent') {
  return renderWithProviders(<DonationReceiptPage />, {
    route: `/donate/receipt/${paymentId}`,
    path: '/donate/receipt/:paymentId',
    persona,
  });
}

describe('DonationReceiptPage', () => {
  it('prints the donor’s own receipt in both languages, as a donation and without a period', async () => {
    const { container } = renderReceipt('dpay-demo-transfer');
    expect(
      await screen.findByRole('heading', { name: 'Donation receipt', level: 2 }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Разписка за дарение' })).toBeInTheDocument();
    expect(screen.getAllByText('Donation to the Foundation').length).toBeGreaterThan(0);
    expect(screen.getAllByText('DEMO-TRANSFER-0001', { selector: 'dd' })).toHaveLength(2);
    expect(container.querySelector('[data-field="period"]')).toBeNull();
    expect(screen.getByRole('button', { name: 'Print or save as PDF' })).toBeInTheDocument();
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
  });

  it('is not found for anyone else, the treasurer included', async () => {
    renderReceipt('dpay-demo-transfer', 'sysadmin');
    expect(await screen.findByText('Page not found')).toBeInTheDocument();
    expect(screen.queryByText('DEMO-TRANSFER-0001')).not.toBeInTheDocument();
  });
});
