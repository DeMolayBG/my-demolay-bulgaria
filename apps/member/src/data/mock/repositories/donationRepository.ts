import { can } from '@/auth/policy';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@/data/errors';
import type { DonationRepository } from '@/data/repositories';
import { notifyUsers } from '@/data/mock/services/notify';
import { isAdultUser } from '@/data/mock/services/ages';
import { appendAudit, db, mockCall, requireSubject } from '@/data/store';
import type { DonationPaymentRow } from '@/data/store/schema';
import type { ID, Subject } from '@/domain';
import {
  CAMPAIGN_CONSENT_VERSION,
  CAMPAIGN_GIVING,
  campaignConsentAllowed,
  DONATION_KINDS,
  DONATION_LIMITS,
  donationAmountValid,
  TRANSFER_MAX_CENTS,
  TRANSFER_REFERENCE_MAX,
  type CampaignConsent,
  type CampaignFilter,
  type CampaignRow,
  type DonationPayment,
  type DonationPreferences,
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
/** The switch of the campaign list and the fundraising-contact consent (SQL: `donation_campaigns_enabled`). */
export const CAMPAIGNS_SETTING = 'donation_campaigns_enabled';

export function campaignsEnabled(): boolean {
  return db.get('appSettings', CAMPAIGNS_SETTING)?.value === 'true';
}

function prefsOf(userId: ID): DonationPreferences {
  const row = db.get('donationPreferences', userId);
  return { showName: row?.showName ?? false, wantsReceipt: row?.wantsReceipt ?? false };
}

function eligible(userId: ID): boolean {
  const member = db.get('members', userId);
  return !!member && campaignConsentAllowed(member.memberType, isAdultUser(userId, clock.now()));
}

/** The newest answer of the account (rows are kept in the order they were written, as the SQL `seq`). */
function latestConsent(userId: ID) {
  return db
    .list('donationCampaignConsents')
    .filter((c) => c.userId === userId)
    .at(-1);
}

function consentOf(userId: ID): CampaignConsent {
  const c = latestConsent(userId);
  return {
    offered: campaignsEnabled(),
    eligible: eligible(userId),
    currentVersion: CAMPAIGN_CONSENT_VERSION,
    granted: c?.granted ?? false,
    version: c?.version ?? null,
    givenAt: c?.givenAt ?? null,
  };
}

function paymentJson(p: DonationPaymentRow): DonationPayment {
  return {
    id: p.id,
    kind: p.kind,
    method: p.method,
    amountCents: p.amountCents,
    currency: 'EUR',
    receivedOn: p.receivedOn,
    reference: p.reference,
    receiptNumber: db.get('donationReceipts', p.id)?.number ?? null,
  };
}

/** The next receipt number of the year, gapless (`internal.donation_next_receipt_number`). */
function nextReceiptNumber(): string {
  const year = today().slice(0, 4);
  const prefix = `DM-D-${year}-`;
  const last = db
    .list('donationReceipts')
    .filter((r) => r.number.startsWith(prefix))
    .reduce((n, r) => Math.max(n, Number(r.number.slice(prefix.length))), 0);
  return `${prefix}${String(last + 1).padStart(6, '0')}`;
}

function issueReceipt(payment: DonationPaymentRow, actor: Subject | null): string {
  const existing = db.get('donationReceipts', payment.id);
  if (existing) return existing.number;
  const number = nextReceiptNumber();
  db.upsert('donationReceipts', { id: payment.id, number, issuedAt: clock.nowIso() });
  appendAudit(actor, {
    action: 'donation.receipt_issued',
    entityType: 'payment',
    entityId: payment.id,
    chapterId: null,
    summary: { kind: 'key', key: 'donationsDb.audit.receiptIssued' },
    metadata: { paymentId: payment.id },
  });
  return number;
}

/** `internal.donation_booked`: the receipt when wanted, then the thanks (ти for members, вие for parents). */
function booked(payment: DonationPaymentRow, actor: Subject | null) {
  const number = prefsOf(payment.userId).wantsReceipt ? issueReceipt(payment, actor) : null;
  const parent = db.get('members', payment.userId)?.memberType === 'parent';
  const key = `donationsDb.notifications.${number ? 'thanksReceipt' : 'thanks'}${parent ? 'Parent' : ''}`;
  const params = {
    amount: (payment.amountCents / 100).toFixed(2),
    receiptNumber: number ?? '',
    method: payment.method,
  };
  notifyUsers([payment.userId], {
    category: 'account',
    title: { kind: 'key', key: `${key}.title`, params },
    body: { kind: 'key', key: `${key}.body`, params },
    link: {
      to: number ? `/donate/receipt/${payment.id}` : '/donate',
      entityType: 'payment',
      entityId: payment.id,
    },
    actorId: actor && actor.userId !== payment.userId ? actor.userId : null,
  });
}

function recordsTransfers(subject: Subject): boolean {
  return can(subject, 'payment.record', NATIONAL);
}

function readsAll(subject: Subject): Subject {
  if (!can(subject, 'payment.read.all', NATIONAL)) {
    throw new ForbiddenError('permission_denied', 'payment.read.all');
  }
  return subject;
}

/** `internal.donation_campaign_rows`. */
function campaignRows(filter: CampaignFilter = {}): CampaignRow[] {
  const giving = filter.giving ?? 'all';
  if (!(CAMPAIGN_GIVING as readonly string[]).includes(giving)) {
    throw new ValidationError({ filter: 'invalid' }, 'dbCore.errors.invalidInput');
  }
  const rows: CampaignRow[] = [];
  for (const member of db.list('members')) {
    const c = latestConsent(member.userId);
    if (!c?.granted) continue;
    if (db.get('users', member.userId)?.status !== 'active') continue;
    if (!eligible(member.userId)) continue;
    if (filter.chapterId && member.chapterId !== filter.chapterId) continue;
    const gifts = db.list('donationPayments').filter((p) => p.userId === member.userId);
    const dates = gifts.map((p) => p.receivedOn).sort();
    const total = gifts.reduce((n, p) => n + p.amountCents, 0);
    const monthlyActive = db
      .list('donationSubscriptions')
      .some((s) => s.userId === member.userId && s.state === 'active');
    const lastOn = dates.at(-1) ?? null;
    if (filter.lastAfter && !(lastOn && lastOn >= filter.lastAfter)) continue;
    if (filter.lastBefore && !(lastOn && lastOn <= filter.lastBefore)) continue;
    if (filter.minTotalCents != null && total < filter.minTotalCents) continue;
    if (filter.maxTotalCents != null && total > filter.maxTotalCents) continue;
    if (giving === 'monthly' && !monthlyActive) continue;
    if (giving === 'one_off' && (gifts.length === 0 || monthlyActive)) continue;
    if (giving === 'none' && gifts.length > 0) continue;
    const chapter = db.get('chapters', member.chapterId);
    rows.push({
      userId: member.userId,
      name: member.displayName,
      email: member.private.email ?? null,
      chapterId: member.chapterId,
      chapterName: chapter?.name ?? { en: '', bg: '' },
      memberType: member.memberType,
      firstOn: dates[0] ?? null,
      lastOn,
      totalCents: total,
      count: gifts.length,
      monthlyActive,
      consentAt: c.givenAt,
      consentVersion: c.version,
    });
  }
  return rows.sort(
    (a, b) => a.name.en.localeCompare(b.name.en) || a.userId.localeCompare(b.userId),
  );
}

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
    method: 'card',
    receivedOn: today(),
    sessionId,
    subscriptionId,
    reference: null,
    recordedBy: null,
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
  booked(db.get('donationPayments', id)!, null);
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
          history: [...mine].sort(newest).slice(0, HISTORY_MAX).map(paymentJson),
          totalCents: mine.reduce((n, p) => n + p.amountCents, 0),
          count: mine.length,
          preferences: prefsOf(subject.userId),
          campaignConsent: consentOf(subject.userId),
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
        const transfers = rows.filter((p) => p.method === 'bank_transfer');
        const named: DonationReport['named'] = [];
        for (const userId of new Set(rows.map((p) => p.userId))) {
          if (!prefsOf(userId).showName) continue;
          const member = db.get('members', userId);
          if (!member) continue;
          const gifts = rows.filter((p) => p.userId === userId);
          named.push({
            userId,
            displayName: member.displayName,
            chapterName: db.get('chapters', member.chapterId)?.name ?? { en: '', bg: '' },
            totalCents: gifts.reduce((n, p) => n + p.amountCents, 0),
            count: gifts.length,
            lastOn: gifts
              .map((p) => p.receivedOn)
              .sort()
              .at(-1)!,
            monthlyActive: activeSubs.some((s) => s.userId === userId),
          });
        }
        named.sort(
          (a, b) =>
            b.totalCents - a.totalCents ||
            a.displayName.en.localeCompare(b.displayName.en) ||
            a.userId.localeCompare(b.userId),
        );
        return {
          from,
          to,
          months,
          totals: {
            ...sumRow(rows),
            donors: new Set(rows.map((p) => p.userId)).size,
            transferCents: transfers.reduce((n, p) => n + p.amountCents, 0),
            transferCount: transfers.length,
          },
          activeMonthly: {
            count: activeSubs.length,
            monthlyCents: activeSubs.reduce((n, s) => n + s.amountCents, 0),
          },
          named,
        };
      }),

    setPreferences: (preferences) =>
      mockCall((): DonationPreferences => {
        const subject = active();
        if (
          typeof preferences.showName !== 'boolean' ||
          typeof preferences.wantsReceipt !== 'boolean'
        ) {
          throw new ValidationError({ preferences: 'invalid' }, 'dbCore.errors.invalidInput');
        }
        const current = db.get('donationPreferences', subject.userId);
        const same = current
          ? current.showName === preferences.showName &&
            current.wantsReceipt === preferences.wantsReceipt
          : !preferences.showName && !preferences.wantsReceipt;
        if (same) return prefsOf(subject.userId);
        db.upsert('donationPreferences', {
          id: subject.userId,
          showName: preferences.showName,
          wantsReceipt: preferences.wantsReceipt,
          updatedAt: clock.nowIso(),
        });
        appendAudit(subject, {
          action: 'donation.preferences_changed',
          entityType: 'member',
          entityId: subject.userId,
          chapterId: null,
          summary: { kind: 'key', key: 'donationsDb.audit.preferencesChanged' },
          metadata: { ...preferences },
        });
        return prefsOf(subject.userId);
      }),

    issueReceipt: (paymentId) =>
      mockCall(() => {
        const subject = active();
        const payment = db.get('donationPayments', paymentId);
        if (!payment || payment.userId !== subject.userId) {
          throw new NotFoundError('donation_payment', paymentId);
        }
        return { paymentId, number: issueReceipt(payment, subject) };
      }),

    receipt: (paymentId) =>
      mockCall(() => {
        const subject = active();
        const payment = db.get('donationPayments', paymentId);
        const receipt = db.get('donationReceipts', paymentId);
        if (!payment || payment.userId !== subject.userId || !receipt) {
          throw new NotFoundError('donation_receipt', paymentId);
        }
        const member = db.get('members', payment.userId)!;
        return {
          paymentId,
          number: receipt.number,
          issuedAt: receipt.issuedAt,
          amountCents: payment.amountCents,
          currency: 'EUR' as const,
          kind: payment.kind,
          method: payment.method,
          receivedOn: payment.receivedOn,
          reference: payment.reference,
          payer: { displayName: member.displayName, demId: member.demId },
          chapterName: db.get('chapters', member.chapterId)?.name ?? { en: '', bg: '' },
        };
      }),

    setCampaignConsent: (granted) =>
      mockCall((): CampaignConsent => {
        const subject = active();
        if (typeof granted !== 'boolean') {
          throw new ValidationError({ granted: 'invalid' }, 'dbCore.errors.invalidInput');
        }
        if (granted) {
          if (!campaignsEnabled()) throw new ConflictError('donationsDb.errors.campaignsOff');
          if (!eligible(subject.userId)) {
            throw new ForbiddenError(
              'permission_denied',
              undefined,
              'donationsDb.errors.consentAdultsOnly',
            );
          }
        }
        if ((latestConsent(subject.userId)?.granted ?? false) === granted) {
          return consentOf(subject.userId);
        }
        db.upsert('donationCampaignConsents', {
          id: createId('dcc'),
          userId: subject.userId,
          version: CAMPAIGN_CONSENT_VERSION,
          granted,
          givenAt: clock.nowIso(),
        });
        appendAudit(subject, {
          action: 'donation.campaign_consent_changed',
          entityType: 'member',
          entityId: subject.userId,
          chapterId: null,
          summary: { kind: 'key', key: 'donationsDb.audit.campaignConsentChanged' },
          metadata: { granted, version: CAMPAIGN_CONSENT_VERSION },
        });
        return consentOf(subject.userId);
      }),

    searchDonors: (query) =>
      mockCall(() => {
        const subject = active();
        if (!recordsTransfers(subject))
          throw new ForbiddenError('permission_denied', 'payment.record');
        const q = query.trim();
        if (q.length < 2 || q.length > 80) return [];
        const lower = q.toLowerCase();
        return db
          .list('members')
          .filter((m) => db.get('users', m.userId)?.status === 'active')
          .filter(
            (m) =>
              m.displayName.en.toLowerCase().includes(lower) ||
              m.displayName.bg.toLowerCase().includes(lower) ||
              (m.demId !== null && m.demId.toUpperCase() === q.toUpperCase()),
          )
          .sort((a, b) => a.displayName.en.localeCompare(b.displayName.en))
          .slice(0, 20)
          .map((m) => ({
            userId: m.userId,
            displayName: m.displayName,
            demId: m.demId,
            memberType: m.memberType,
            chapterName: db.get('chapters', m.chapterId)?.name ?? { en: '', bg: '' },
          }));
      }),

    recordTransfer: (input) =>
      mockCall(() => {
        const subject = active();
        if (!recordsTransfers(subject))
          throw new ForbiddenError('permission_denied', 'payment.record');
        if (!db.get('members', input.userId)) throw new NotFoundError('member', input.userId);
        if (
          !Number.isInteger(input.amountCents) ||
          input.amountCents < 1 ||
          input.amountCents > TRANSFER_MAX_CENTS
        ) {
          throw new ValidationError({ amountCents: 'range' }, 'donationsDb.errors.transferAmount');
        }
        const now = today();
        const earliest = `${Number(now.slice(0, 4)) - 3}${now.slice(4)}`;
        if (!input.receivedOn || input.receivedOn > now || input.receivedOn < earliest) {
          throw new ValidationError({ receivedOn: 'range' }, 'donationsDb.errors.transferDate');
        }
        const reference = input.reference.trim();
        if (reference.length < 1 || reference.length > TRANSFER_REFERENCE_MAX) {
          throw new ValidationError(
            { reference: 'invalid' },
            'donationsDb.errors.transferReference',
          );
        }
        if (
          db
            .list('donationPayments')
            .some(
              (p) =>
                p.method === 'bank_transfer' &&
                p.reference?.toUpperCase() === reference.toUpperCase(),
            )
        ) {
          throw new ConflictError('donationsDb.errors.transferReferenceUsed');
        }
        const id = createId('dpay');
        const row: DonationPaymentRow = {
          id,
          userId: input.userId,
          kind: 'one_off',
          method: 'bank_transfer',
          amountCents: input.amountCents,
          receivedOn: input.receivedOn,
          sessionId: null,
          subscriptionId: null,
          reference,
          recordedBy: subject.userId,
          createdAt: clock.nowIso(),
        };
        db.transaction(() => {
          db.upsert('donationPayments', row);
          appendAudit(subject, {
            action: 'donation.transfer_recorded',
            entityType: 'payment',
            entityId: id,
            chapterId: null,
            summary: { kind: 'key', key: 'donationsDb.audit.transferRecorded' },
            metadata: {
              paymentId: id,
              amountCents: input.amountCents,
              receivedOn: input.receivedOn,
            },
          });
          booked(row, subject);
        });
        return { ...paymentJson(row), userId: input.userId };
      }),

    campaignList: (filter) =>
      mockCall(() => {
        readsAll(active());
        if (!campaignsEnabled()) return { enabled: false, rows: [] };
        return { enabled: true, rows: campaignRows(filter) };
      }),

    campaignExport: (filter) =>
      mockCall(() => {
        const subject = readsAll(active());
        if (!campaignsEnabled()) throw new ConflictError('donationsDb.errors.campaignsOff');
        const rows = campaignRows(filter);
        appendAudit(subject, {
          action: 'donation.campaign_exported',
          entityType: 'payment',
          entityId: 'export:campaign',
          chapterId: null,
          summary: { kind: 'key', key: 'donationsDb.audit.campaignExported' },
          metadata: { rows: rows.length },
        });
        return { rows };
      }),

    setCampaignsEnabled: (enabled) =>
      mockCall(() => {
        const subject = active();
        if (!can(subject, 'system.manage')) {
          throw new ForbiddenError('permission_denied', 'system.manage');
        }
        db.upsert('appSettings', { id: CAMPAIGNS_SETTING, value: enabled ? 'true' : 'false' });
        appendAudit(subject, {
          action: 'setting.changed',
          entityType: 'setting',
          entityId: CAMPAIGNS_SETTING,
          chapterId: null,
          summary: { kind: 'key', key: 'messages.audit.settingChanged' },
          metadata: { key: CAMPAIGNS_SETTING, enabled },
        });
        return { enabled };
      }),
  };
}
