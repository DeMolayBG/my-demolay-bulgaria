import { afterEach, describe, expect, it, vi } from 'vitest';

import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@/data/errors';
import { db } from '@/data/store';
import { DONATION_LIMITS, donationAmountValid } from '@/domain/types/donations';

import { auditEntries, signInAs } from '../testing';
import { createMockDonationRepository } from './donationRepository';

const donations = createMockDonationRepository();

afterEach(() => vi.unstubAllEnvs());

describe('donation amounts', () => {
  it('takes whole euros within the limits of the kind', () => {
    expect(donationAmountValid('one_off', 500)).toBe(true);
    expect(donationAmountValid('one_off', 500_000)).toBe(true);
    expect(donationAmountValid('one_off', 400)).toBe(false);
    expect(donationAmountValid('one_off', 1_050)).toBe(false);
    expect(donationAmountValid('monthly', 5_000)).toBe(true);
    expect(donationAmountValid('monthly', 5_100)).toBe(false);
    expect(donationAmountValid('monthly', Number.NaN)).toBe(false);
  });
});

describe('mock donation repository', () => {
  it('shows each account its own donations only', async () => {
    signInAs('parent');
    const parent = await donations.my();
    expect(parent.monthly?.amountCents).toBe(1_000);
    expect(
      parent.history.filter((p) => p.method === 'card').every((p) => p.kind === 'monthly'),
    ).toBe(true);
    expect(parent.history.filter((p) => p.method === 'bank_transfer')).toHaveLength(1);
    expect(parent.limits).toEqual(DONATION_LIMITS);
    expect(parent.paymentProvider).toBe('disabled');
    signInAs('active_member');
    const member = await donations.my();
    expect(member.monthly).toBeNull();
    expect(member.history.map((p) => [p.kind, p.amountCents])).toEqual([['one_off', 2_000]]);
    expect(member.totalCents).toBe(2_000);
  });

  it('refuses amounts outside the limits and a second monthly donation', async () => {
    signInAs('active_member');
    await expect(donations.checkoutPrepare('one_off', 300)).rejects.toBeInstanceOf(ValidationError);
    await expect(donations.checkoutPrepare('monthly', 6_000)).rejects.toBeInstanceOf(
      ValidationError,
    );
    signInAs('parent');
    await expect(donations.checkoutPrepare('monthly', 1_000)).rejects.toBeInstanceOf(ConflictError);
  });

  it('prepares an audited session; the card page stays closed while card payment is off', async () => {
    signInAs('chapter_treasurer');
    const prepared = await donations.checkoutPrepare('one_off', 5_000);
    expect(prepared).toMatchObject({ kind: 'one_off', amountCents: 5_000, currency: 'EUR' });
    expect(auditEntries('donation.checkout_started')).toHaveLength(1);
    expect(auditEntries('donation.checkout_started')[0]?.chapterId).toBeNull();
    await expect(donations.startCheckout(prepared.sessionId)).rejects.toMatchObject({
      reasonKey: 'dues.errors.providerDisabled',
    });
  });

  it('with card payment on: a one-off gift is paid once and a monthly one starts', async () => {
    vi.stubEnv('VITE_PAYMENTS_STRIPE', 'on');
    signInAs('active_member');
    const once = await donations.checkoutPrepare('one_off', 1_000);
    expect((await donations.startCheckout(once.sessionId)).url).toBe(
      `/donate?checkout=success&session=${once.sessionId}`,
    );
    await expect(donations.startCheckout(once.sessionId)).rejects.toBeInstanceOf(ConflictError);
    const monthly = await donations.checkoutPrepare('monthly', 2_000);
    await donations.startCheckout(monthly.sessionId);
    const mine = await donations.my();
    expect(mine.monthly?.amountCents).toBe(2_000);
    expect(mine.count).toBe(3);
    expect(auditEntries('donation.payment_received')).toHaveLength(2);
    expect(auditEntries('donation.subscription_started')).toHaveLength(1);
    signInAs('parent');
    await expect(donations.startCheckout(once.sessionId)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('stops the own monthly donation, never anyone else’s', async () => {
    signInAs('active_member');
    const id = db.list('donationSubscriptions').find((s) => s.userId === 'u-parent')?.id ?? '';
    await expect(donations.cancelMonthly(id)).rejects.toBeInstanceOf(NotFoundError);
    signInAs('parent');
    expect(await donations.cancelMonthly(id)).toEqual({ subscriptionId: id, state: 'cancelled' });
    expect((await donations.my()).monthly).toBeNull();
    expect(auditEntries('donation.subscription_cancelled')).toHaveLength(1);
    await expect(donations.cancelMonthly(id)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('gives the totals to the national readers of payments only, naming only who chose it', async () => {
    for (const persona of ['active_member', 'parent', 'chapter_treasurer'] as const) {
      signInAs(persona);
      await expect(donations.report()).rejects.toBeInstanceOf(ForbiddenError);
    }
    signInAs('sysadmin');
    const report = await donations.report();
    expect(report.months).toHaveLength(12);
    expect(report.totals).toEqual({
      oneOffCents: 7_000,
      oneOffCount: 2,
      monthlyCents: 2_000,
      monthlyCount: 2,
      donors: 2,
      transferCents: 5_000,
      transferCount: 1,
    });
    expect(report.activeMonthly).toEqual({ count: 1, monthlyCents: 1_000 });
    // the demo parent chose to be named; the demo member did not
    expect(report.named.map((d) => [d.userId, d.totalCents, d.count])).toEqual([
      ['u-parent', 7_000, 3],
    ]);
    expect(JSON.stringify(report)).not.toMatch(/u-member/);
    await expect(donations.report({ from: '2020-01-01', to: '2027-01-01' })).rejects.toBeInstanceOf(
      ValidationError,
    );
  });
});

describe('donations follow-up (owner, 2026-12-29)', () => {
  const thanks = (userId: string) =>
    db
      .list('notifications')
      .filter((n) => n.userId === userId && n.title.kind === 'key')
      .map((n) => (n.title.kind === 'key' ? n.title.key : ''))
      .filter((key) => key.startsWith('donationsDb.notifications.'));

  it('keeps the choices off by default and audits a change only', async () => {
    signInAs('active_member');
    expect((await donations.my()).preferences).toEqual({ showName: false, wantsReceipt: false });
    await donations.setPreferences({ showName: false, wantsReceipt: false });
    expect(auditEntries('donation.preferences_changed')).toHaveLength(0);
    await donations.setPreferences({ showName: true, wantsReceipt: true });
    expect((await donations.my()).preferences).toEqual({ showName: true, wantsReceipt: true });
    expect(auditEntries('donation.preferences_changed')).toHaveLength(1);
  });

  it('issues a receipt at booking when wanted, and on request otherwise; only the donor reads it', async () => {
    vi.stubEnv('VITE_PAYMENTS_STRIPE', 'on');
    signInAs('active_member');
    const plain = await donations.checkoutPrepare('one_off', 1_000);
    await donations.startCheckout(plain.sessionId);
    let mine = await donations.my();
    const first = mine.history.find((p) => p.amountCents === 1_000 && p.method === 'card');
    expect(first?.receiptNumber).toBeNull();
    expect(thanks('u-member')).toContain('donationsDb.notifications.thanks.title');
    await expect(donations.receipt(first!.id)).rejects.toBeInstanceOf(NotFoundError);
    const issued = await donations.issueReceipt(first!.id);
    expect(issued.number).toMatch(/^DM-D-\d{4}-\d{6}$/);
    expect((await donations.issueReceipt(first!.id)).number).toBe(issued.number);

    await donations.setPreferences({ showName: false, wantsReceipt: true });
    const wanted = await donations.checkoutPrepare('one_off', 3_000);
    await donations.startCheckout(wanted.sessionId);
    mine = await donations.my();
    const second = mine.history.find((p) => p.amountCents === 3_000);
    expect(second?.receiptNumber).toMatch(/^DM-D-/);
    expect(thanks('u-member')).toContain('donationsDb.notifications.thanksReceipt.title');
    expect((await donations.receipt(second!.id)).method).toBe('card');

    signInAs('sysadmin');
    await expect(donations.receipt(second!.id)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('lets only the national recorders book a bank transfer, once per reference, thanking the donor', async () => {
    const input = {
      userId: 'u-parent',
      amountCents: 1_250,
      receivedOn: '2026-12-01',
      reference: 'BANK-TEST-1',
    };
    for (const persona of ['active_member', 'chapter_treasurer', 'national_coordinator'] as const) {
      signInAs(persona);
      await expect(donations.recordTransfer(input)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(donations.searchDonors('Pa')).rejects.toBeInstanceOf(ForbiddenError);
    }
    signInAs('sysadmin');
    expect((await donations.searchDonors('x')).length).toBe(0);
    await expect(donations.recordTransfer({ ...input, amountCents: 0 })).rejects.toBeInstanceOf(
      ValidationError,
    );
    await expect(
      donations.recordTransfer({ ...input, receivedOn: '2999-01-01' }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(donations.recordTransfer({ ...input, reference: ' ' })).rejects.toBeInstanceOf(
      ValidationError,
    );
    const booked = await donations.recordTransfer(input);
    expect(booked).toMatchObject({ method: 'bank_transfer', userId: 'u-parent' });
    await expect(
      donations.recordTransfer({ ...input, reference: 'bank-test-1' }),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(auditEntries('donation.transfer_recorded')).toHaveLength(1);
    // the demo parent wants receipts and reads вие
    expect(thanks('u-parent')).toContain('donationsDb.notifications.thanksReceiptParent.title');
    signInAs('parent');
    const mine = await donations.my();
    expect(mine.history.some((p) => p.id === booked.id && p.method === 'bank_transfer')).toBe(true);
  });

  it('collects the fundraising consent only while switched on, never from a minor', async () => {
    signInAs('parent');
    expect((await donations.my()).campaignConsent).toMatchObject({
      offered: false,
      eligible: true,
      granted: false,
    });
    await expect(donations.setCampaignConsent(true)).rejects.toBeInstanceOf(ConflictError);
    signInAs('national_coordinator');
    await expect(donations.setCampaignsEnabled(true)).rejects.toBeInstanceOf(ForbiddenError);
    signInAs('sysadmin');
    expect(await donations.setCampaignsEnabled(true)).toEqual({ enabled: true });

    signInAs('active_member');
    expect((await donations.my()).campaignConsent.eligible).toBe(false);
    await expect(donations.setCampaignConsent(true)).rejects.toMatchObject({
      messageKey: 'donationsDb.errors.consentAdultsOnly',
    });
    signInAs('parent');
    const given = await donations.setCampaignConsent(true);
    expect(given).toMatchObject({ granted: true, version: '2026-12' });
    expect(auditEntries('donation.campaign_consent_changed')).toHaveLength(1);
  });

  it('lists only consenting adults and parents, filters them, and audits the export', async () => {
    signInAs('sysadmin');
    await donations.setCampaignsEnabled(true);
    signInAs('parent');
    await donations.setCampaignConsent(true);
    signInAs('chapter_secretary');
    await donations.setCampaignConsent(true);

    signInAs('active_member');
    await expect(donations.campaignList()).rejects.toBeInstanceOf(ForbiddenError);
    signInAs('sysadmin');
    const all = await donations.campaignList();
    expect(all.enabled).toBe(true);
    expect(all.rows.map((r) => r.userId).sort()).toEqual(['u-officer', 'u-parent']);
    const parent = all.rows.find((r) => r.userId === 'u-parent');
    expect(parent).toMatchObject({ monthlyActive: true, count: 3, totalCents: 7_000 });
    expect((await donations.campaignList({ giving: 'none' })).rows.map((r) => r.userId)).toEqual([
      'u-officer',
    ]);
    expect(
      (await donations.campaignList({ minTotalCents: 5_000 })).rows.map((r) => r.userId),
    ).toEqual(['u-parent']);
    const exported = await donations.campaignExport({ giving: 'monthly' });
    expect(exported.rows.map((r) => r.userId)).toEqual(['u-parent']);
    expect(auditEntries('donation.campaign_exported')).toHaveLength(1);

    // withdrawal takes the parent off the list; switching off closes it
    signInAs('parent');
    await donations.setCampaignConsent(false);
    signInAs('sysadmin');
    expect((await donations.campaignList()).rows.map((r) => r.userId)).toEqual(['u-officer']);
    await donations.setCampaignsEnabled(false);
    expect(await donations.campaignList()).toEqual({ enabled: false, rows: [] });
    await expect(donations.campaignExport()).rejects.toBeInstanceOf(ConflictError);
  });
});
