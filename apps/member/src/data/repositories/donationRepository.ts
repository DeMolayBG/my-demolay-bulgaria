import type { ID } from '@/domain';
import type {
  DonationCheckout,
  DonationKind,
  DonationReport,
  DonationReportQuery,
  MyDonations,
} from '@/domain/types/donations';

/**
 * In-app donations (owner, 2026-12-29). Any active signed-in account donates; each reads only its own donations. The
 * amount the provider charges is fixed on the server when the session is prepared, never sent with the checkout. The
 * totals report is for `payment.read.all` at national level and names nobody.
 */
export interface DonationRepository {
  /** `donation_my`. The own card state, limits, active monthly donation and history. */
  my(): Promise<MyDonations>;
  /**
   * `donation_checkout_prepare`. One-off 5 to 5000 EUR, monthly 5 to 50 EUR, whole euros.
   * @throws ValidationError `donationsDb.errors.amount`; ConflictError `donationsDb.errors.monthlyActive`.
   */
  checkoutPrepare(kind: DonationKind, amountCents: number): Promise<DonationCheckout>;
  /** The `payment-checkout` function with `purpose: 'donation'`: the hosted page address. */
  startCheckout(sessionId: ID): Promise<{ url: string }>;
  /** The `donation-cancel` function: stops the own monthly donation at once. */
  cancelMonthly(subscriptionId: ID): Promise<{ subscriptionId: ID; state: 'cancelled' }>;
  /** `donation_report` (payment.read.all, national). */
  report(query?: DonationReportQuery): Promise<DonationReport>;
}
