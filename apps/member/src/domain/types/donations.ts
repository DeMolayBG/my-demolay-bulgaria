/**
 * Donations (owner, 2026-12-29: "each user can donate through their log in"). Every signed-in account gives a one-off
 * amount or a monthly amount by card from inside the app; each reads only its own donations. A donation is never scored
 * by the points system and never shown to other members. Money is whole cents; amounts are whole euros. Pure TypeScript:
 * the same rules as `donation_checkout_prepare` (migration 20260101985210).
 */
import type { ID, ISODate, ISODateTime, LocalizedText } from './common';
import type { MemberType } from './access';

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

/** How a gift came: by card in the app, or by bank transfer recorded by the National Treasurer. */
export const DONATION_METHODS = ['card', 'bank_transfer'] as const;
export type DonationMethod = (typeof DONATION_METHODS)[number];

export interface DonationPayment {
  id: ID;
  kind: DonationKind;
  method: DonationMethod;
  amountCents: number;
  currency: 'EUR';
  receivedOn: ISODate;
  /** The bank reference of a recorded transfer; null for a card gift. */
  reference: string | null;
  /** The receipt, once issued (at booking when the donor wants receipts, or on request). */
  receiptNumber: string | null;
}

/** The donor's choices (owner, 2026-12-29: "depends on what the donor wants"). Both off by default. */
export interface DonationPreferences {
  /** The treasurer may see the donor's name with the gifts. */
  showName: boolean;
  /** A receipt is issued and e-mailed for every gift. */
  wantsReceipt: boolean;
}

export const DEFAULT_DONATION_PREFERENCES: DonationPreferences = {
  showName: false,
  wantsReceipt: false,
};

/** The version of the fundraising-contact consent text (the same constant as the SQL). */
export const CAMPAIGN_CONSENT_VERSION = '2026-12';

/** The separate, optional consent to be contacted about fundraising campaigns (adults and parents only). */
export interface CampaignConsent {
  /** The switch `donation_campaigns_enabled` is on (off until the privacy notice covers it). */
  offered: boolean;
  /** An adult or a parent; a minor is never asked. */
  eligible: boolean;
  currentVersion: string;
  granted: boolean;
  version: string | null;
  givenAt: ISODateTime | null;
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
  preferences: DonationPreferences;
  campaignConsent: CampaignConsent;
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
  totals: DonationReportRow & { donors: number; transferCents: number; transferCount: number };
  activeMonthly: { count: number; monthlyCents: number };
  /** Only the donors who chose to be named; everyone else is in the totals only. */
  named: NamedDonor[];
}

export interface NamedDonor {
  userId: ID;
  displayName: LocalizedText;
  chapterName: LocalizedText;
  totalCents: number;
  count: number;
  lastOn: ISODate;
  monthlyActive: boolean;
}

/** The donor's own receipt of one gift (series DM-D-YYYY-NNNNNN). */
export interface DonationReceipt {
  paymentId: ID;
  number: string;
  issuedAt: ISODateTime;
  amountCents: number;
  currency: 'EUR';
  kind: DonationKind;
  method: DonationMethod;
  receivedOn: ISODate;
  reference: string | null;
  payer: { displayName: LocalizedText; demId: string | null };
  chapterName: LocalizedText;
}

/** An account the National Treasurer can book a transfer for (never an e-mail). */
export interface DonorCandidate {
  userId: ID;
  displayName: LocalizedText;
  demId: string | null;
  memberType: MemberType;
  chapterName: LocalizedText;
}

export interface TransferInput {
  userId: ID;
  amountCents: number;
  receivedOn: ISODate;
  reference: string;
}

/** The transfer limits the database enforces: up to 5000 EUR, cents allowed, not in the future, at most three years back. */
export const TRANSFER_MAX_CENTS = 500_000;
export const TRANSFER_REFERENCE_MAX = 140;

/** Who gives how: every one with an active monthly gift, those who gave but have none, those who never gave. */
export const CAMPAIGN_GIVING = ['all', 'monthly', 'one_off', 'none'] as const;
export type CampaignGiving = (typeof CAMPAIGN_GIVING)[number];

export interface CampaignFilter {
  chapterId?: ID | null;
  giving?: CampaignGiving;
  lastAfter?: ISODate | null;
  lastBefore?: ISODate | null;
  minTotalCents?: number | null;
  maxTotalCents?: number | null;
}

/** One consenting account in the campaign list. */
export interface CampaignRow {
  userId: ID;
  name: LocalizedText;
  email: string | null;
  chapterId: ID;
  chapterName: LocalizedText;
  memberType: MemberType;
  firstOn: ISODate | null;
  lastOn: ISODate | null;
  totalCents: number;
  count: number;
  monthlyActive: boolean;
  consentAt: ISODateTime;
  consentVersion: string;
}

export interface CampaignList {
  enabled: boolean;
  rows: CampaignRow[];
}

/** The amount bands of the campaign filter (total given, in cents; the upper bound is inclusive). */
export const CAMPAIGN_BANDS = {
  any: { min: null, max: null },
  under50: { min: null, max: 4_999 },
  from50: { min: 5_000, max: 19_999 },
  from200: { min: 20_000, max: 99_999 },
  from1000: { min: 100_000, max: null },
} as const satisfies Record<string, { min: number | null; max: number | null }>;
export type CampaignBand = keyof typeof CAMPAIGN_BANDS;

/** Whether an account may give the fundraising-contact consent: an adult or a parent (never a minor). */
export function campaignConsentAllowed(memberType: MemberType, isAdult: boolean): boolean {
  return memberType === 'parent' || isAdult;
}

export interface DonationReportQuery {
  /** First day of the first month; default 11 months before `to`. */
  from?: ISODate;
  /** Any day of the last month; default this month. At most 36 months in all. */
  to?: ISODate;
}
