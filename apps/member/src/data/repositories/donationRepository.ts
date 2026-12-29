import type { ID } from '@/domain';
import type {
  CampaignConsent,
  CampaignFilter,
  CampaignList,
  CampaignRow,
  DonationCheckout,
  DonationKind,
  DonationPayment,
  DonationPreferences,
  DonationReceipt,
  DonationReport,
  DonationReportQuery,
  DonorCandidate,
  MyDonations,
  TransferInput,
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
  /** `donation_report` (payment.read.all, national): totals, and by name only the donors who chose it. */
  report(query?: DonationReportQuery): Promise<DonationReport>;
  /** `donation_preferences_set`: the own choices (named to the treasurer, receipts). Audited when they change. */
  setPreferences(preferences: DonationPreferences): Promise<DonationPreferences>;
  /** `donation_receipt_issue`: the receipt of an own gift (one per gift; an existing one is returned). */
  issueReceipt(paymentId: ID): Promise<{ paymentId: ID; number: string }>;
  /** `donation_receipt_get`: the own receipt; anyone else's, or a gift without one, is not found. */
  receipt(paymentId: ID): Promise<DonationReceipt>;
  /**
   * `donation_campaign_consent_set`: the fundraising-contact consent. Giving it needs the switch on and an adult or a
   * parent; withdrawing is always possible.
   * @throws ConflictError `donationsDb.errors.campaignsOff`; ForbiddenError `donationsDb.errors.consentAdultsOnly`.
   */
  setCampaignConsent(granted: boolean): Promise<CampaignConsent>;
  /** `donation_donor_search` (national payment.record): accounts by name or DeM ID. */
  searchDonors(query: string): Promise<DonorCandidate[]>;
  /**
   * `donation_transfer_record` (national payment.record): books a bank transfer to the account's donations.
   * @throws ValidationError `donationsDb.errors.transfer*`; ConflictError `donationsDb.errors.transferReferenceUsed`.
   */
  recordTransfer(input: TransferInput): Promise<DonationPayment & { userId: ID }>;
  /** `donation_campaign_list` (national payment.read.all): consenting adults and parents; empty while switched off. */
  campaignList(filter?: CampaignFilter): Promise<CampaignList>;
  /** `donation_campaign_export`: the same rows for the CSV. Audited. */
  campaignExport(filter?: CampaignFilter): Promise<{ rows: CampaignRow[] }>;
  /** `donation_campaigns_set_enabled` (system.manage). */
  setCampaignsEnabled(enabled: boolean): Promise<{ enabled: boolean }>;
}
