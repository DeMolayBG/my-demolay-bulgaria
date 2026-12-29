import { z } from 'zod';

/**
 * Donations contracts (owner, 2026-12-29; written against `20260101985210_donations_rpcs.sql`). Strict zod schemas for
 * what the donation functions return; the Supabase adapter maps them to the domain types (same key sets). Amounts are whole
 * cents (whole euros only), dates are `YYYY-MM-DD`. A donation is never scored and never shown to other members.
 */

const id = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const cents = z.number().int();
const count = z.number().int().nonnegative();
export const DONATION_KINDS = ['one_off', 'monthly'] as const;
const kind = z.enum(DONATION_KINDS);
export const DONATION_METHODS = ['card', 'bank_transfer'] as const;
const method = z.enum(DONATION_METHODS);
const localized = z.strictObject({ en: z.string(), bg: z.string() });
const MEMBER_TYPES = ['active', 'senior', 'advisor', 'parent'] as const;

/** The donor's choices (follow-up 2026-12-29): named to the treasurer, receipts. Both off by default. */
export const donationPreferencesSchema = z.strictObject({
  showName: z.boolean(),
  wantsReceipt: z.boolean(),
});

/** The fundraising-contact consent of the caller (`donation_campaign_consent_set` answers the same). */
export const donationCampaignConsentSchema = z.strictObject({
  /** The switch `donation_campaigns_enabled`: the consent is offered only while it is on. */
  offered: z.boolean(),
  /** An adult or a parent; a minor is never asked. */
  eligible: z.boolean(),
  currentVersion: z.string(),
  granted: z.boolean(),
  version: z.string().nullable(),
  givenAt: z.string().nullable(),
});

/** One gift as the donor's history reads it. */
export const donationPaymentSchema = z.strictObject({
  id,
  kind,
  method,
  amountCents: cents,
  currency: z.literal('EUR'),
  receivedOn: date,
  reference: z.string().nullable(),
  receiptNumber: z.string().nullable(),
});

export const donationLimitsSchema = z.strictObject({
  oneOffMinCents: cents,
  oneOffMaxCents: cents,
  monthlyMinCents: cents,
  monthlyMaxCents: cents,
});

/** `donation_my`: the caller's own page. */
export const donationMySchema = z.strictObject({
  paymentProvider: z.enum(['ready', 'disabled']),
  limits: donationLimitsSchema,
  monthly: z
    .strictObject({ id, amountCents: cents, currency: z.literal('EUR'), startedAt: z.string() })
    .nullable(),
  history: z.array(donationPaymentSchema),
  totalCents: cents,
  count,
  preferences: donationPreferencesSchema,
  campaignConsent: donationCampaignConsentSchema,
});

/** `donation_checkout_prepare`: the session SQL prepared, with the amount it fixed. */
export const donationCheckoutSchema = z.strictObject({
  sessionId: id,
  kind,
  amountCents: cents,
  currency: z.literal('EUR'),
});

/** `donation_checkout_session`: what the payment-checkout function reads back with the caller's token. */
export const donationCheckoutSessionSchema = z.strictObject({
  sessionId: id,
  kind,
  amountCents: cents,
  currency: z.literal('EUR'),
  expiresAt: z.string(),
  providerSessionId: z.string().nullable(),
});

/** `donation_cancel_target`: the caller's own active monthly donation, read by the donation-cancel function. */
export const donationCancelTargetSchema = z.strictObject({
  subscriptionId: id,
  providerSubscriptionId: z.string(),
});

const reportRow = z.strictObject({
  oneOffCents: cents,
  oneOffCount: count,
  monthlyCents: cents,
  monthlyCount: count,
});

/** `donation_report` (payment.read.all, national): aggregates only, newest month first. */
export const donationReportSchema = z.strictObject({
  from: date,
  to: date,
  months: z.array(reportRow.extend({ month: date })),
  totals: reportRow.extend({ donors: count, transferCents: cents, transferCount: count }),
  activeMonthly: z.strictObject({ count, monthlyCents: cents }),
  /** Only the donors who chose to be named, with their gifts in the range; everyone else is in the totals only. */
  named: z.array(
    z.strictObject({
      userId: id,
      displayName: localized,
      chapterName: localized,
      totalCents: cents,
      count,
      lastOn: date,
      monthlyActive: z.boolean(),
    }),
  ),
});

/** `donation_receipt_issue`: the donor's receipt of an own gift (one per gift). */
export const donationReceiptIssueSchema = z.strictObject({ paymentId: id, number: z.string() });

/** `donation_receipt_get`: the donor's own receipt; nobody else reads it. */
export const donationReceiptSchema = z.strictObject({
  paymentId: id,
  number: z.string().regex(/^DM-D-\d{4}-\d{6}$/),
  issuedAt: z.string(),
  amountCents: cents,
  currency: z.literal('EUR'),
  kind,
  method,
  receivedOn: date,
  reference: z.string().nullable(),
  payer: z.strictObject({ displayName: localized, demId: z.string().nullable() }),
  chapterName: localized,
});

/** `donation_donor_search` (national payment.record): name, DeM ID, type and chapter; never an e-mail. */
export const donationDonorSearchSchema = z.array(
  z.strictObject({
    userId: id,
    displayName: localized,
    demId: z.string().nullable(),
    memberType: z.enum(MEMBER_TYPES),
    chapterName: localized,
  }),
);

/** `donation_transfer_record`: the booked transfer as the donor's history reads it, with the account. */
export const donationTransferSchema = donationPaymentSchema.extend({ userId: id });

const campaignRow = z.strictObject({
  userId: id,
  name: localized,
  email: z.string().nullable(),
  chapterId: id,
  chapterName: localized,
  memberType: z.enum(MEMBER_TYPES),
  firstOn: date.nullable(),
  lastOn: date.nullable(),
  totalCents: cents,
  count,
  monthlyActive: z.boolean(),
  consentAt: z.string(),
  consentVersion: z.string(),
});

/** `donation_campaign_list` (national payment.read.all): consenting adults and parents only; empty while switched off. */
export const donationCampaignListSchema = z.strictObject({
  enabled: z.boolean(),
  rows: z.array(campaignRow),
});

/** `donation_campaign_export`: the same rows for the CSV (audited). */
export const donationCampaignExportSchema = z.strictObject({ rows: z.array(campaignRow) });

/** `donation_campaigns_set_enabled` (system.manage). */
export const donationCampaignSwitchSchema = z.strictObject({ enabled: z.boolean() });

export type DonationMyDto = z.infer<typeof donationMySchema>;
export type DonationReportDto = z.infer<typeof donationReportSchema>;
export type DonationCampaignListDto = z.infer<typeof donationCampaignListSchema>;
