import { afterEach, describe, expect, it, vi } from 'vitest';

import { FOUNDATION_PAYMENT_DETAILS } from '@/config/foundation';
import { auditEntries } from '@/data/mock/testing';
import { db } from '@/data/store';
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

  it('lets the donor choose, when donating, to be named and to get receipts; both start unticked', async () => {
    vi.stubEnv('VITE_PAYMENTS_STRIPE', 'on');
    vi.spyOn(checkoutNavigation, 'go').mockImplementation(() => undefined);
    const { user } = renderDonate({ persona: 'chapter_treasurer' });
    const choices = await screen.findByRole('region', { name: 'Your choices' });
    // The choices show once (owner QA, 2027-01-02): their own card, above the donate form.
    expect(screen.getAllByText('Your choices')).toHaveLength(1);
    expect(screen.queryByRole('group', { name: 'Your choices' })).not.toBeInTheDocument();
    const named = within(choices).getByRole('checkbox', {
      name: 'The treasurer may see my name with my donations',
    });
    const receipt = within(choices).getByRole('checkbox', {
      name: 'I want a receipt for every donation',
    });
    expect(named).not.toBeChecked();
    expect(receipt).not.toBeChecked();
    await user.click(receipt);
    await user.click(screen.getByRole('button', { name: 'Donate €20.00' }));
    await waitFor(() => expect(auditEntries('donation.payment_received')).toHaveLength(1));
    expect(auditEntries('donation.preferences_changed')).toHaveLength(1);
    expect(db.get('donationPreferences', 'u-treasurer')).toMatchObject({
      showName: false,
      wantsReceipt: true,
    });
    expect(db.list('donationReceipts')).toHaveLength(2);
  });

  it('keeps the amount picked in the form when the choices are saved', async () => {
    vi.stubEnv('VITE_PAYMENTS_STRIPE', 'on');
    const { user } = renderDonate({ persona: 'chapter_treasurer' });
    await user.click(await screen.findByRole('radio', { name: '€50.00' }));
    const choices = screen.getByRole('region', { name: 'Your choices' });
    await user.click(
      within(choices).getByRole('checkbox', { name: 'I want a receipt for every donation' }),
    );
    await user.click(within(choices).getByRole('button', { name: 'Save choices' }));
    await waitFor(() => expect(auditEntries('donation.preferences_changed')).toHaveLength(1));
    expect(screen.getByRole('radio', { name: '€50.00' })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Donate €50.00' })).toBeInTheDocument();
  });

  it('shows how each gift came and its receipt, and changes the choices later', async () => {
    const { user, container } = renderDonate({ persona: 'parent' });
    const table = await screen.findByRole('table', { name: 'Your donations, newest first' });
    expect(within(table).getByText('Bank transfer')).toBeInTheDocument();
    expect(within(table).getByRole('link', { name: /^Receipt DM-D-/ })).toBeInTheDocument();
    expect(within(table).getAllByRole('button', { name: 'Get receipt' }).length).toBeGreaterThan(0);
    const card = screen.getByRole('region', { name: 'Your choices' });
    const named = within(card).getByRole('checkbox', {
      name: 'The treasurer may see my name with my donations',
    });
    expect(named).toBeChecked();
    await user.click(named);
    await user.click(within(card).getByRole('button', { name: 'Save choices' }));
    await waitFor(() => expect(auditEntries('donation.preferences_changed')).toHaveLength(1));
    expect(db.get('donationPreferences', 'u-parent')?.showName).toBe(false);
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
  });

  it('asks for the fundraising consent separately, unticked, only while switched on', async () => {
    renderDonate({ persona: 'parent' });
    await screen.findByRole('table', { name: 'Your donations, newest first' });
    expect(screen.queryByText('Fundraising campaigns')).not.toBeInTheDocument();
  });

  it('records the consent of a parent and lets it be withdrawn', async () => {
    db.upsert('appSettings', { id: 'donation_campaigns_enabled', value: 'true' });
    const { user } = renderDonate({ persona: 'parent' });
    const card = await screen.findByRole('region', { name: 'Fundraising campaigns' });
    const box = within(card).getByRole('checkbox', {
      name: 'I agree to be contacted about fundraising campaigns',
    });
    expect(box).not.toBeChecked();
    expect(within(card).getByRole('button', { name: 'Save' })).toBeDisabled();
    await user.click(box);
    await user.click(within(card).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(auditEntries('donation.campaign_consent_changed')).toHaveLength(1));
    await user.click(await within(card).findByRole('button', { name: 'Withdraw consent' }));
    await waitFor(() => expect(auditEntries('donation.campaign_consent_changed')).toHaveLength(2));
  });

  it('never asks a minor for the fundraising consent', async () => {
    db.upsert('appSettings', { id: 'donation_campaigns_enabled', value: 'true' });
    renderDonate({ persona: 'active_member' });
    await screen.findByRole('table', { name: 'Your donations, newest first' });
    expect(screen.queryByText('Fundraising campaigns')).not.toBeInTheDocument();
  });
});
