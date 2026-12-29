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
    expect(parent.history.every((p) => p.kind === 'monthly')).toBe(true);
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

  it('gives the totals to the national readers of payments only, with no names', async () => {
    for (const persona of ['active_member', 'parent', 'chapter_treasurer'] as const) {
      signInAs(persona);
      await expect(donations.report()).rejects.toBeInstanceOf(ForbiddenError);
    }
    signInAs('sysadmin');
    const report = await donations.report();
    expect(report.months).toHaveLength(12);
    expect(report.totals).toEqual({
      oneOffCents: 2_000,
      oneOffCount: 1,
      monthlyCents: 2_000,
      monthlyCount: 2,
      donors: 2,
    });
    expect(report.activeMonthly).toEqual({ count: 1, monthlyCents: 1_000 });
    expect(JSON.stringify(report)).not.toMatch(/u-parent|u-member/);
    await expect(donations.report({ from: '2020-01-01', to: '2027-01-01' })).rejects.toBeInstanceOf(
      ValidationError,
    );
  });
});
