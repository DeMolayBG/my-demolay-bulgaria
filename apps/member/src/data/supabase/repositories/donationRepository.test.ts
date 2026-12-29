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
    {
      id: SESSION,
      kind: 'monthly',
      method: 'card',
      amountCents: 1000,
      currency: 'EUR',
      receivedOn: '2027-01-10',
      reference: null,
      receiptNumber: 'DM-D-2027-000001',
    },
  ],
  totalCents: 1000,
  count: 1,
  preferences: { showName: false, wantsReceipt: true },
  campaignConsent: {
    offered: false,
    eligible: true,
    currentVersion: '2026-12',
    granted: false,
    version: null,
    givenAt: null,
  },
};
const USER = '8f1c2d3e-4a5b-4c6d-8e7f-001122334455';
const CHAPTER = '9f1c2d3e-4a5b-4c6d-8e7f-001122334455';

describe('donations', () => {
  it('my reads donation_my, which passes its contract', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const fake = createFakeSupabase({ rpc: { donation_my: mine } });
    await expect(createSupabaseDonationRepository(fake.deps).my()).resolves.toEqual(mine);
    expect(errors).not.toHaveBeenCalled();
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
      totals: {
        oneOffCents: 0,
        oneOffCount: 0,
        monthlyCents: 0,
        monthlyCount: 0,
        donors: 0,
        transferCents: 0,
        transferCount: 0,
      },
      activeMonthly: { count: 0, monthlyCents: 0 },
      named: [],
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

  it('saves the choices and the consent as audited writes', async () => {
    const consent = { ...mine.campaignConsent, offered: true, granted: true, version: '2026-12' };
    const fake = createFakeSupabase({
      rpc: {
        donation_preferences_set: { showName: true, wantsReceipt: false },
        donation_campaign_consent_set: { ...consent, givenAt: '2027-01-10T09:00:00+00:00' },
      },
    });
    const repo = createSupabaseDonationRepository(fake.deps);
    await repo.setPreferences({ showName: true, wantsReceipt: false });
    expect(fake.rpcCalls('donation_preferences_set')[0]?.args).toMatchObject({
      p_show_name: true,
      p_wants_receipt: false,
    });
    expect(fake.rpcCalls('donation_preferences_set')[0]?.args).toHaveProperty('p_request_id');
    await repo.setCampaignConsent(true);
    expect(fake.rpcCalls('donation_campaign_consent_set')[0]?.args).toMatchObject({
      p_granted: true,
    });
  });

  it('issues and reads the own receipt; an id that is not a uuid is not found', async () => {
    const receipt = {
      paymentId: SESSION,
      number: 'DM-D-2027-000002',
      issuedAt: '2027-01-10T09:00:00+00:00',
      amountCents: 2500,
      currency: 'EUR',
      kind: 'one_off',
      method: 'bank_transfer',
      receivedOn: '2027-01-09',
      reference: 'BANK-1',
      payer: { displayName: { en: 'Donor', bg: 'Дарител' }, demId: null },
      chapterName: { en: 'Chapter', bg: 'Обител' },
    };
    const fake = createFakeSupabase({
      rpc: {
        donation_receipt_issue: { paymentId: SESSION, number: receipt.number },
        donation_receipt_get: receipt,
      },
    });
    const repo = createSupabaseDonationRepository(fake.deps);
    await expect(repo.issueReceipt(SESSION)).resolves.toEqual({
      paymentId: SESSION,
      number: receipt.number,
    });
    await expect(repo.receipt(SESSION)).resolves.toEqual(receipt);
    await expect(repo.receipt('dpay-1')).rejects.toBeInstanceOf(NotFoundError);
    await expect(repo.issueReceipt('dpay-1')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('searches donors and records a transfer with the fields the SQL takes', async () => {
    const fake = createFakeSupabase({
      rpc: {
        donation_donor_search: [
          {
            userId: USER,
            displayName: { en: 'Donor', bg: 'Дарител' },
            demId: null,
            memberType: 'parent',
            chapterName: { en: 'Chapter', bg: 'Обител' },
          },
        ],
        donation_transfer_record: {
          id: SESSION,
          userId: USER,
          kind: 'one_off',
          method: 'bank_transfer',
          amountCents: 1250,
          currency: 'EUR',
          receivedOn: '2027-01-09',
          reference: 'BANK-1',
          receiptNumber: null,
        },
      },
    });
    const repo = createSupabaseDonationRepository(fake.deps);
    await expect(repo.searchDonors('Do')).resolves.toHaveLength(1);
    expect(fake.rpcCalls('donation_donor_search')[0]?.args).toEqual({ p_query: 'Do' });
    await repo.recordTransfer({
      userId: USER,
      amountCents: 1250,
      receivedOn: '2027-01-09',
      reference: 'BANK-1',
    });
    expect(fake.rpcCalls('donation_transfer_record')[0]?.args).toMatchObject({
      p_user: USER,
      p_amount_cents: 1250,
      p_received_on: '2027-01-09',
      p_reference: 'BANK-1',
    });
    await expect(
      repo.recordTransfer({
        userId: 'u-1',
        amountCents: 1,
        receivedOn: '2027-01-09',
        reference: 'x',
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('sends only the campaign filters that are set; the export is an audited write', async () => {
    const fake = createFakeSupabase({
      rpc: {
        donation_campaign_list: { enabled: false, rows: [] },
        donation_campaign_export: { rows: [] },
        donation_campaigns_set_enabled: { enabled: true },
      },
    });
    const repo = createSupabaseDonationRepository(fake.deps);
    await repo.campaignList({
      chapterId: CHAPTER,
      giving: 'all',
      minTotalCents: 5000,
      maxTotalCents: null,
    });
    expect(fake.rpcCalls('donation_campaign_list')[0]?.args).toEqual({
      p_filter: { chapterId: CHAPTER, minTotalCents: 5000 },
    });
    await repo.campaignExport({ giving: 'monthly', lastAfter: '2026-01-01' });
    expect(fake.rpcCalls('donation_campaign_export')[0]?.args).toMatchObject({
      p_filter: { giving: 'monthly', lastAfter: '2026-01-01' },
    });
    expect(fake.rpcCalls('donation_campaign_export')[0]?.args).toHaveProperty('p_request_id');
    await expect(repo.setCampaignsEnabled(true)).resolves.toEqual({ enabled: true });
  });
});
