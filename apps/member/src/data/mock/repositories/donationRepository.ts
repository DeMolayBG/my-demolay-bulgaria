import { can } from '@/auth/policy';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@/data/errors';
import type { DonationRepository } from '@/data/repositories';
import { appendAudit, db, mockCall, requireSubject } from '@/data/store';
import type { DonationPaymentRow } from '@/data/store/schema';
import type { Subject } from '@/domain';
import {
  DONATION_KINDS,
  DONATION_LIMITS,
  donationAmountValid,
  type DonationReport,
  type DonationReportRow,
  type MyDonations,
} from '@/domain/types/donations';
import { toSofiaDateKey } from '@/i18n/format';
import { clock } from '@/lib/clock';
import { createId } from '@/lib/ids';

/**
 * Donations — emulated `donation_my`, `donation_checkout_prepare`, `donation_report` and (the card provider's events,
 * applied at once) the `payment-checkout` and `donation-cancel` functions (owner, 2026-12-29). The checks and error keys
 * follow migration 20260101985210. Card donations follow the same switch as the dues card button (`VITE_PAYMENTS_STRIPE`):
 * while it is off the page offers the bank transfer only.
 */

const PROVIDER_READY = (): boolean => import.meta.env.VITE_PAYMENTS_STRIPE === 'on';
const NATIONAL = { chapterId: null, level: 'national' } as const;
const HISTORY_MAX = 100;

function active(): Subject {
  const subject = requireSubject();
  if (subject.accountStatus !== 'active') throw new ForbiddenError('account_inactive');
  return subject;
}

const today = () => toSofiaDateKey(clock.now());
const monthOf = (date: string) => `${date.slice(0, 7)}-01`;

function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 10);
}

function newest(a: DonationPaymentRow, b: DonationPaymentRow): number {
  return b.receivedOn.localeCompare(a.receivedOn) || b.createdAt.localeCompare(a.createdAt);
}

function sumRow(rows: DonationPaymentRow[]): DonationReportRow {
  const once = rows.filter((p) => p.kind === 'one_off');
  const monthly = rows.filter((p) => p.kind === 'monthly');
  const sum = (list: DonationPaymentRow[]) => list.reduce((n, p) => n + p.amountCents, 0);
  return {
    oneOffCents: sum(once),
    oneOffCount: once.length,
    monthlyCents: sum(monthly),
    monthlyCount: monthly.length,
  };
}

function record(
  subject: Subject,
  kind: 'one_off' | 'monthly',
  amountCents: number,
  sessionId: string,
  subscriptionId: string | null,
) {
  const id = createId('dpay');
  db.upsert('donationPayments', {
    id,
    userId: subject.userId,
    kind,
    amountCents,
    receivedOn: today(),
    sessionId,
    subscriptionId,
    createdAt: clock.nowIso(),
  });
  appendAudit(null, {
    action: 'donation.payment_received',
    entityType: 'payment',
    entityId: id,
    chapterId: null,
    summary: { kind: 'key', key: 'donationsDb.audit.paymentReceived' },
    metadata: { kind, amountCents },
  });
}

export function createMockDonationRepository(): DonationRepository {
  return {
    my: () =>
      mockCall((): MyDonations => {
        const subject = active();
        const mine = db.list('donationPayments').filter((p) => p.userId === subject.userId);
        const monthly = db
          .list('donationSubscriptions')
          .find((s) => s.userId === subject.userId && s.state === 'active');
        return {
          paymentProvider: PROVIDER_READY() ? 'ready' : 'disabled',
          limits: { ...DONATION_LIMITS },
          monthly: monthly
            ? {
                id: monthly.id,
                amountCents: monthly.amountCents,
                currency: 'EUR',
                startedAt: monthly.startedAt,
              }
            : null,
          history: [...mine]
            .sort(newest)
            .slice(0, HISTORY_MAX)
            .map((p) => ({
              id: p.id,
              kind: p.kind,
              amountCents: p.amountCents,
              currency: 'EUR' as const,
              receivedOn: p.receivedOn,
            })),
          totalCents: mine.reduce((n, p) => n + p.amountCents, 0),
          count: mine.length,
        };
      }),

    checkoutPrepare: (kind, amountCents) =>
      mockCall(() => {
        const subject = active();
        if (!(DONATION_KINDS as readonly string[]).includes(kind)) {
          throw new ValidationError({ kind: 'invalid' }, 'dbCore.errors.invalidInput');
        }
        if (!donationAmountValid(kind, amountCents)) {
          throw new ValidationError({ amountCents: 'range' }, 'donationsDb.errors.amount');
        }
        if (
          kind === 'monthly' &&
          db
            .list('donationSubscriptions')
            .some((s) => s.userId === subject.userId && s.state === 'active')
        ) {
          throw new ConflictError('donationsDb.errors.monthlyActive');
        }
        const id = createId('dons');
        db.upsert('donationSessions', {
          id,
          userId: subject.userId,
          kind,
          amountCents,
          state: 'pending',
          createdAt: clock.nowIso(),
        });
        appendAudit(subject, {
          action: 'donation.checkout_started',
          entityType: 'payment',
          entityId: id,
          chapterId: null,
          summary: { kind: 'key', key: 'donationsDb.audit.checkoutStarted' },
          metadata: { sessionId: id, kind, amountCents },
        });
        return { sessionId: id, kind, amountCents, currency: 'EUR' as const };
      }),

    startCheckout: (sessionId) =>
      mockCall(() => {
        const subject = active();
        if (!PROVIDER_READY()) throw new ConflictError('dues.errors.providerDisabled');
        const session = db.get('donationSessions', sessionId);
        if (!session || session.userId !== subject.userId) {
          throw new NotFoundError('donation_session', sessionId);
        }
        if (session.state !== 'pending') throw new ConflictError('dues.errors.sessionState');
        // the demo has no card page: the provider's events are applied at once
        db.transaction(() => {
          if (session.kind === 'monthly') {
            const subscriptionId = createId('dsub');
            db.upsert('donationSubscriptions', {
              id: subscriptionId,
              userId: subject.userId,
              sessionId,
              amountCents: session.amountCents,
              state: 'active',
              startedAt: clock.nowIso(),
              cancelledAt: null,
              cancelledBy: null,
            });
            appendAudit(null, {
              action: 'donation.subscription_started',
              entityType: 'payment',
              entityId: subscriptionId,
              chapterId: null,
              summary: { kind: 'key', key: 'donationsDb.audit.subscriptionStarted' },
              metadata: { sessionId, amountCents: session.amountCents },
            });
            record(subject, 'monthly', session.amountCents, sessionId, subscriptionId);
          } else {
            record(subject, 'one_off', session.amountCents, sessionId, null);
          }
          db.upsert('donationSessions', { ...session, state: 'paid' });
        });
        const params = new URLSearchParams({ checkout: 'success', session: sessionId });
        return { url: `/donate?${params.toString()}` };
      }),

    cancelMonthly: (subscriptionId) =>
      mockCall(() => {
        // unlike the function, the demo stops a monthly donation even with card payments off: its seed has one
        const subject = active();
        const sub = db.get('donationSubscriptions', subscriptionId);
        if (!sub || sub.userId !== subject.userId || sub.state !== 'active') {
          throw new NotFoundError('donation_subscription', subscriptionId);
        }
        db.upsert('donationSubscriptions', {
          ...sub,
          state: 'cancelled',
          cancelledAt: clock.nowIso(),
          cancelledBy: 'donor',
        });
        appendAudit(subject, {
          action: 'donation.subscription_cancelled',
          entityType: 'payment',
          entityId: sub.id,
          chapterId: null,
          summary: { kind: 'key', key: 'donationsDb.audit.subscriptionCancelled' },
          metadata: { by: 'donor' },
        });
        return { subscriptionId: sub.id, state: 'cancelled' as const };
      }),

    report: (query) =>
      mockCall((): DonationReport => {
        const subject = active();
        if (!can(subject, 'payment.read.all', NATIONAL)) {
          throw new ForbiddenError('permission_denied', 'payment.read.all');
        }
        const to = monthOf(query?.to ?? today());
        const from = monthOf(query?.from ?? addMonths(to, -11));
        if (to < from || from < addMonths(to, -35)) {
          throw new ValidationError({ from: 'range' }, 'dbCore.errors.invalidInput');
        }
        const end = addMonths(to, 1);
        const rows = db
          .list('donationPayments')
          .filter((p) => p.receivedOn >= from && p.receivedOn < end);
        const months: DonationReport['months'] = [];
        for (let m = to; m >= from; m = addMonths(m, -1)) {
          months.push({ month: m, ...sumRow(rows.filter((p) => monthOf(p.receivedOn) === m)) });
        }
        const activeSubs = db.list('donationSubscriptions').filter((s) => s.state === 'active');
        return {
          from,
          to,
          months,
          totals: { ...sumRow(rows), donors: new Set(rows.map((p) => p.userId)).size },
          activeMonthly: {
            count: activeSubs.length,
            monthlyCents: activeSubs.reduce((n, s) => n + s.amountCents, 0),
          },
        };
      }),
  };
}
