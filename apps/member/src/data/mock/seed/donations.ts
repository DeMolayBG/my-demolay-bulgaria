import type {
  DonationPaymentRow,
  DonationPreferenceRow,
  DonationReceiptRow,
  DonationSessionRow,
  DonationSubscriptionRow,
} from '@/data/store/schema';
import { toSofiaDateKey } from '@/i18n/format';

/**
 * Demo donations (fictional; owner, 2026-12-29). The demo parent gives 10 EUR a month, started two months before the seed
 * date (two months paid); the demo member gave 20 EUR once ten days before. Dates follow the seed date, so the totals
 * report always has something to show.
 */
export function seedDonations(now: Date): {
  sessions: DonationSessionRow[];
  subscriptions: DonationSubscriptionRow[];
  payments: DonationPaymentRow[];
  preferences: DonationPreferenceRow[];
  receipts: DonationReceiptRow[];
} {
  const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000);
  const started = daysAgo(60);
  const sessions: DonationSessionRow[] = [
    {
      id: 'dons-demo-monthly',
      userId: 'u-parent',
      kind: 'monthly',
      amountCents: 1_000,
      state: 'paid',
      createdAt: started.toISOString(),
    },
    {
      id: 'dons-demo-once',
      userId: 'u-member',
      kind: 'one_off',
      amountCents: 2_000,
      state: 'paid',
      createdAt: daysAgo(10).toISOString(),
    },
  ];
  const subscriptions: DonationSubscriptionRow[] = [
    {
      id: 'dsub-demo-monthly',
      userId: 'u-parent',
      sessionId: 'dons-demo-monthly',
      amountCents: 1_000,
      state: 'active',
      startedAt: started.toISOString(),
      cancelledAt: null,
      cancelledBy: null,
    },
  ];
  const month = (id: string, at: Date): DonationPaymentRow => ({
    id,
    userId: 'u-parent',
    kind: 'monthly',
    amountCents: 1_000,
    receivedOn: toSofiaDateKey(at),
    method: 'card',
    sessionId: 'dons-demo-monthly',
    subscriptionId: 'dsub-demo-monthly',
    reference: null,
    recordedBy: null,
    createdAt: at.toISOString(),
  });
  const payments: DonationPaymentRow[] = [
    month('dpay-demo-m1', started),
    month('dpay-demo-m2', daysAgo(30)),
    {
      id: 'dpay-demo-once',
      userId: 'u-member',
      kind: 'one_off',
      method: 'card',
      amountCents: 2_000,
      receivedOn: toSofiaDateKey(daysAgo(10)),
      sessionId: 'dons-demo-once',
      subscriptionId: null,
      reference: null,
      recordedBy: null,
      createdAt: daysAgo(10).toISOString(),
    },
    // a bank transfer the National Treasurer recorded for the demo parent (follow-up 2026-12-29)
    {
      id: 'dpay-demo-transfer',
      userId: 'u-parent',
      kind: 'one_off',
      method: 'bank_transfer',
      amountCents: 5_000,
      receivedOn: toSofiaDateKey(daysAgo(20)),
      sessionId: null,
      subscriptionId: null,
      reference: 'DEMO-TRANSFER-0001',
      recordedBy: 'u-admin',
      createdAt: daysAgo(20).toISOString(),
    },
  ];
  // the demo parent chose to be named and to get receipts; the transfer has its receipt
  const preferences: DonationPreferenceRow[] = [
    { id: 'u-parent', showName: true, wantsReceipt: true, updatedAt: started.toISOString() },
  ];
  const receipts: DonationReceiptRow[] = [
    {
      id: 'dpay-demo-transfer',
      number: `DM-D-${toSofiaDateKey(daysAgo(20)).slice(0, 4)}-000001`,
      issuedAt: daysAgo(20).toISOString(),
    },
  ];
  return { sessions, subscriptions, payments, preferences, receipts };
}
