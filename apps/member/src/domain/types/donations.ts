/**
 * Donations (owner, 2026-12-29: "each user can donate through their log in"). Every signed-in account gives a one-off
 * amount or a monthly amount by card from inside the app; each reads only its own donations. A donation is never scored
 * by the points system and never shown to other members. Money is whole cents; amounts are whole euros. Pure TypeScript:
 * the same rules as `donation_checkout_prepare` (migration 20260101985210).
 */
import type { ID, ISODate, ISODateTime } from './common';

export const DONATION_KINDS = ['one_off', 'monthly'] as const;
export type DonationKind = (typeof DONATION_KINDS)[number];

export interface DonationLimits {
  oneOffMinCents: number;
  oneOffMaxCents: number;
  monthlyMinCents: number;
  monthlyMaxCents: number;
}

/** The limits the database enforces (shown and checked first in the app; the server is the authority). */
export const DONATION_LIMITS: DonationLimits = {
  oneOffMinCents: 500,
  oneOffMaxCents: 500_000,
  monthlyMinCents: 500,
  monthlyMaxCents: 5_000,
};

/** The amounts offered as one tap, in cents (owner: one-off with presets and a custom amount; monthly 5 to 50 EUR). */
export const DONATION_PRESETS: Record<DonationKind, readonly number[]> = {
  one_off: [1_000, 2_000, 5_000, 10_000],
  monthly: [500, 1_000, 2_000, 5_000],
};

/** Whether an amount is allowed for the kind: whole euros within the limits. */
export function donationAmountValid(
  kind: DonationKind,
  cents: number,
  limits: DonationLimits = DONATION_LIMITS,
): boolean {
  const [min, max] =
    kind === 'monthly'
      ? [limits.monthlyMinCents, limits.monthlyMaxCents]
      : [limits.oneOffMinCents, limits.oneOffMaxCents];
  return Number.isInteger(cents) && cents % 100 === 0 && cents >= min && cents <= max;
}

export interface DonationPayment {
  id: ID;
  kind: DonationKind;
  amountCents: number;
  currency: 'EUR';
  receivedOn: ISODate;
}

export interface MonthlyDonation {
  id: ID;
  amountCents: number;
  currency: 'EUR';
  startedAt: ISODateTime;
}

/** `donation_my`: the own page. */
export interface MyDonations {
  /** `ready` once the owner has set up card payments; the build switch must also be on. */
  paymentProvider: 'ready' | 'disabled';
  limits: DonationLimits;
  monthly: MonthlyDonation | null;
  /** Newest first, at most 100. */
  history: DonationPayment[];
  totalCents: number;
  count: number;
}

export interface DonationCheckout {
  sessionId: ID;
  kind: DonationKind;
  amountCents: number;
  currency: 'EUR';
}

export interface DonationReportRow {
  oneOffCents: number;
  oneOffCount: number;
  monthlyCents: number;
  monthlyCount: number;
}

/** `donation_report` (payment.read.all, national): aggregates only, newest month first. */
export interface DonationReport {
  from: ISODate;
  to: ISODate;
  months: (DonationReportRow & { month: ISODate })[];
  totals: DonationReportRow & { donors: number };
  activeMonthly: { count: number; monthlyCents: number };
}

export interface DonationReportQuery {
  /** First day of the first month; default 11 months before `to`. */
  from?: ISODate;
  /** Any day of the last month; default this month. At most 36 months in all. */
  to?: ISODate;
}
