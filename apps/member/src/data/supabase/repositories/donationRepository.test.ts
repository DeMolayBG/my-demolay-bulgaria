import { afterEach, describe, expect, it, vi } from 'vitest';

import { ConflictError, NotFoundError } from '@/data/errors';

import { createFakeSupabase, fail } from '../testing/fakeClient';
import { createSupabaseDonationRepository } from './donationRepository';

afterEach(() => vi.restoreAllMocks());

const SESSION = '6f1c2d3e-4a5b-4c6d-8e7f-001122334455';
const SUB = '7f1c2d3e-4a5b-4c6d-8e7f-001122334455';

const mine = {
  paymentProvider: 'disabled',
  limits: {
    oneOffMinCents: 500,
    oneOffMaxCents: 500000,
    monthlyMinCents: 500,
    monthlyMaxCents: 5000,
  },
  monthly: { id: SUB, amountCents: 1000, currency: 'EUR', startedAt: '2027-01-10T09:00:00+00:00' },
  history: [
    { id: SESSION, kind: 'monthly', amountCents: 1000, currency: 'EUR', receivedOn: '2027-01-10' },
  ],
  totalCents: 1000,
  count: 1,
};

describe('donations', () => {
  it('my reads donation_my', async () => {
    const fake = createFakeSupabase({ rpc: { donation_my: mine } });
    await expect(createSupabaseDonationRepository(fake.deps).my()).resolves.toEqual(mine);
  });

  it('prepares with the kind and amount, then opens the checkout with the session only', async () => {
    const bodies: unknown[] = [];
    const fake = createFakeSupabase({
      rpc: {
        donation_checkout_prepare: {
          sessionId: SESSION,
          kind: 'one_off',
          amountCents: 2000,
          currency: 'EUR',
        },
      },
      functions: {
        'payment-checkout': (body) => {
          bodies.push(body);
          return { url: 'https://checkout.example.org/c/pay' };
        },
      },
    });
    const repo = createSupabaseDonationRepository(fake.deps);
    const prepared = await repo.checkoutPrepare('one_off', 2000);
    expect(fake.rpcCalls('donation_checkout_prepare')[0]?.args).toMatchObject({
      p_kind: 'one_off',
      p_amount_cents: 2000,
    });
    expect(fake.rpcCalls('donation_checkout_prepare')[0]?.args).toHaveProperty('p_request_id');
    await expect(repo.startCheckout(prepared.sessionId)).resolves.toEqual({
      url: 'https://checkout.example.org/c/pay',
    });
    expect(bodies).toEqual([{ sessionId: SESSION, purpose: 'donation' }]);
  });

  it('maps an active monthly donation to a conflict', async () => {
    const fake = createFakeSupabase({
      rpc: {
        donation_checkout_prepare: () =>
          fail({
            code: 'PT409',
            message: 'donationsDb.errors.monthlyActive',
            details: null,
            hint: null,
          }),
      },
    });
    await expect(
      createSupabaseDonationRepository(fake.deps).checkoutPrepare('monthly', 1000),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it('cancels through donation-cancel; an id that is not a uuid is not found', async () => {
    const fake = createFakeSupabase({
      functions: { 'donation-cancel': () => ({ subscriptionId: SUB, state: 'cancelled' }) },
    });
    const repo = createSupabaseDonationRepository(fake.deps);
    await expect(repo.cancelMonthly(SUB)).resolves.toEqual({
      subscriptionId: SUB,
      state: 'cancelled',
    });
    await expect(repo.cancelMonthly('dsub-1')).rejects.toBeInstanceOf(NotFoundError);
    await expect(repo.startCheckout('dons-1')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('report passes the range or nulls', async () => {
    const report = {
      from: '2026-02-01',
      to: '2027-01-01',
      months: [],
      totals: { oneOffCents: 0, oneOffCount: 0, monthlyCents: 0, monthlyCount: 0, donors: 0 },
      activeMonthly: { count: 0, monthlyCents: 0 },
    };
    const fake = createFakeSupabase({ rpc: { donation_report: report } });
    const repo = createSupabaseDonationRepository(fake.deps);
    await expect(repo.report()).resolves.toEqual(report);
    expect(fake.rpcCalls('donation_report')[0]?.args).toEqual({ p_from: null, p_to: null });
    await repo.report({ from: '2026-06-01', to: '2026-12-01' });
    expect(fake.rpcCalls('donation_report')[1]?.args).toEqual({
      p_from: '2026-06-01',
      p_to: '2026-12-01',
    });
  });
});
