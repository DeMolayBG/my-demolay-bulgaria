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
  history: z.array(
    z.strictObject({ id, kind, amountCents: cents, currency: z.literal('EUR'), receivedOn: date }),
  ),
  totalCents: cents,
  count,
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
  totals: reportRow.extend({ donors: count }),
  activeMonthly: z.strictObject({ count, monthlyCents: cents }),
});

export type DonationMyDto = z.infer<typeof donationMySchema>;
export type DonationReportDto = z.infer<typeof donationReportSchema>;
