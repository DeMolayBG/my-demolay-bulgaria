import { afterEach, describe, expect, it, vi } from 'vitest';

import { FOUNDATION_PAYMENT_DETAILS } from '@/config/foundation';
import { auditEntries } from '@/data/mock/testing';
import { ibanGroups } from '@/domain/rules/dues';
import { checkoutNavigation } from '@/features/dues/lib/checkout';
import {
  axeViolations,
  renderWithProviders,
  screen,
  summarizeViolations,
  waitFor,
  within,
  type RenderWithProvidersOptions,
} from '@/test';

import DonatePage from './DonatePage';

function renderDonate(options: RenderWithProvidersOptions = {}) {
  return renderWithProviders(<DonatePage />, {
    route: '/donate',
    path: '/donate',
    routes: [{ path: '/donate/report', element: <p>Totals page</p> }],
    ...options,
  });
}

afterEach(() => vi.unstubAllEnvs());

describe('DonatePage', () => {
  it('offers one-off presets, says giving is private, and gives the bank details while card payment is off', async () => {
    const { container } = renderDonate({ persona: 'active_member' });
    expect(await screen.findByRole('heading', { name: 'Donate', level: 1 })).toBeInTheDocument();
    expect(
      await screen.findByText(/No other member sees whether or how much you give/),
    ).toBeInTheDocument();
    const amount = screen.getByRole('group', { name: 'Amount' });
    expect(within(amount).getByRole('radio', { name: '€20.00' })).toBeChecked();
    const button = screen.getByRole('button', { name: 'Donate €20.00' });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription(
      'Card payment is not available yet. You can donate by bank transfer.',
    );
    expect(screen.getByText(ibanGroups(FOUNDATION_PAYMENT_DETAILS.iban))).toBeInTheDocument();
    expect(screen.getByText('Дарение')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Donation totals' })).not.toBeInTheDocument();
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
  });

  it('shows only the own history', async () => {
    renderDonate({ persona: 'active_member' });
    const table = await screen.findByRole('table', { name: 'Your donations, newest first' });
    expect(within(table).getAllByText('One-off')).toHaveLength(1);
    expect(within(table).queryByText('Monthly')).not.toBeInTheDocument();
    expect(screen.getByText('In all: €20.00')).toBeInTheDocument();
  });

  it('checks another amount: whole euros within the limits of the kind', async () => {
    vi.stubEnv('VITE_PAYMENTS_STRIPE', 'on');
    const { user } = renderDonate({ persona: 'active_member' });
    await user.click(await screen.findByRole('radio', { name: 'Every month' }));
    await user.click(screen.getByRole('radio', { name: 'Other amount in euro' }));
    const input = screen.getByRole('textbox', { name: 'Other amount in euro' });
    await user.type(input, '75');
    await user.tab();
    expect(screen.getByText('Enter €5.00 to €50.00 in whole euros.')).toBeInTheDocument();
    expect(input).toHaveAttribute('aria-invalid', 'true');
    await user.clear(input);
    await user.type(input, '30');
    expect(screen.getByRole('button', { name: 'Donate €30.00 every month' })).toBeEnabled();
  });

  it('opens the card page with the amount fixed on the server, then thanks and lists the gift', async () => {
    vi.stubEnv('VITE_PAYMENTS_STRIPE', 'on');
    const go = vi.spyOn(checkoutNavigation, 'go').mockImplementation(() => undefined);
    const { user } = renderDonate({ persona: 'chapter_treasurer' });
    await user.click(await screen.findByRole('radio', { name: '€50.00' }));
    await user.click(screen.getByRole('button', { name: 'Donate €50.00' }));
    await waitFor(() => expect(go).toHaveBeenCalledTimes(1));
    expect(go.mock.calls[0]?.[0]).toMatch(/^\/donate\?checkout=success&session=/);
    expect(auditEntries('donation.checkout_started')).toHaveLength(1);
    expect(auditEntries('donation.payment_received')).toHaveLength(1);
  });

  it('a parent is addressed with "вие", sees the monthly donation and can stop it', async () => {
    const { user } = renderDonate({ persona: 'parent', lang: 'bg' });
    expect(
      await screen.findByText('Подкрепете Фондацията с еднократно или месечно дарение.'),
    ).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Вашите дарения' })).toBeInTheDocument();
    expect(screen.getByText(/10,00\s€ всеки месец от/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Спри месечното дарение' }));
    await user.click(await screen.findByRole('button', { name: 'Спри' }));
    await waitFor(() => expect(auditEntries('donation.subscription_cancelled')).toHaveLength(1));
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Спри месечното дарение' }),
      ).not.toBeInTheDocument(),
    );
  });

  it('a member is addressed with "ти"', async () => {
    renderDonate({ persona: 'active_member', lang: 'bg' });
    expect(
      await screen.findByText('Подкрепи Фондацията с еднократно или месечно дарение.'),
    ).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Твоите дарения' })).toBeInTheDocument();
  });

  it('links the national readers of payments to the totals', async () => {
    renderDonate({ persona: 'sysadmin' });
    expect(await screen.findByRole('link', { name: 'Donation totals' })).toHaveAttribute(
      'href',
      '/donate/report',
    );
  });

  it('thanks the donor after the return from the card page', async () => {
    renderDonate({ persona: 'active_member', route: '/donate?checkout=success&session=s1' });
    expect(
      await screen.findByText(/Thank you! The payment is being confirmed/),
    ).toBeInTheDocument();
  });
});
