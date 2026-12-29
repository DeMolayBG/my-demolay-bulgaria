import {
  donationCampaignConsentSchema,
  donationCampaignExportSchema,
  donationCampaignListSchema,
  donationCampaignSwitchSchema,
  donationCheckoutSchema,
  donationDonorSearchSchema,
  donationMySchema,
  donationPreferencesSchema,
  donationReceiptIssueSchema,
  donationReceiptSchema,
  donationReportSchema,
  donationTransferSchema,
} from '@db/contracts/donations';
import {
  donationCancelResponseSchema,
  paymentCheckoutResponseSchema,
} from '@db/contracts/functions';

import { NotFoundError } from '@/data/errors';
import type { DonationRepository } from '@/data/repositories';
import type { ID } from '@/domain';
import type { CampaignFilter } from '@/domain/types/donations';

import { isUuid } from '../dto';
import { invokeFunction } from '../functions';
import { callRpc, type SupabaseDeps } from '../rpc';

/**
 * The Supabase donations repository (owner, 2026-12-29) on `donation_my`, `donation_checkout_prepare` and
 * `donation_report` (migration 20260101985210), the `payment-checkout` function with `purpose: 'donation'` and the
 * `donation-cancel` function. The database decides who may do what; an id that is not a uuid names nothing, so it is
 * "not found" without a round trip.
 */
export function createSupabaseDonationRepository(deps: SupabaseDeps): DonationRepository {
  const notFound = (type: string, id: ID) => Promise.reject(new NotFoundError(type, id));

  return {
    my() {
      return callRpc(deps, 'donation_my', {}, { contract: donationMySchema });
    },

    checkoutPrepare(kind, amountCents) {
      return callRpc(
        deps,
        'donation_checkout_prepare',
        { p_kind: kind, p_amount_cents: amountCents },
        { audited: true, contract: donationCheckoutSchema },
      );
    },

    startCheckout(sessionId) {
      if (!isUuid(sessionId)) return notFound('donation_session', sessionId);
      return invokeFunction(
        deps,
        'payment-checkout',
        { sessionId, purpose: 'donation' },
        paymentCheckoutResponseSchema,
      );
    },

    cancelMonthly(subscriptionId) {
      if (!isUuid(subscriptionId)) return notFound('donation_subscription', subscriptionId);
      return invokeFunction(
        deps,
        'donation-cancel',
        { subscriptionId },
        donationCancelResponseSchema,
      );
    },

    report(query) {
      return callRpc(
        deps,
        'donation_report',
        { p_from: query?.from ?? null, p_to: query?.to ?? null },
        { contract: donationReportSchema },
      );
    },

    setPreferences(preferences) {
      return callRpc(
        deps,
        'donation_preferences_set',
        { p_show_name: preferences.showName, p_wants_receipt: preferences.wantsReceipt },
        { audited: true, contract: donationPreferencesSchema },
      );
    },

    issueReceipt(paymentId) {
      if (!isUuid(paymentId)) return notFound('donation_payment', paymentId);
      return callRpc(
        deps,
        'donation_receipt_issue',
        { p_payment: paymentId },
        { audited: true, contract: donationReceiptIssueSchema },
      );
    },

    receipt(paymentId) {
      if (!isUuid(paymentId)) return notFound('donation_receipt', paymentId);
      return callRpc(
        deps,
        'donation_receipt_get',
        { p_payment: paymentId },
        { contract: donationReceiptSchema },
      );
    },

    setCampaignConsent(granted) {
      return callRpc(
        deps,
        'donation_campaign_consent_set',
        { p_granted: granted },
        { audited: true, contract: donationCampaignConsentSchema },
      );
    },

    searchDonors(query) {
      return callRpc(
        deps,
        'donation_donor_search',
        { p_query: query },
        { contract: donationDonorSearchSchema },
      );
    },

    recordTransfer(input) {
      if (!isUuid(input.userId)) return notFound('member', input.userId);
      return callRpc(
        deps,
        'donation_transfer_record',
        {
          p_user: input.userId,
          p_amount_cents: input.amountCents,
          p_received_on: input.receivedOn,
          p_reference: input.reference,
        },
        { audited: true, contract: donationTransferSchema },
      );
    },

    campaignList(filter) {
      return callRpc(
        deps,
        'donation_campaign_list',
        { p_filter: campaignFilterJson(filter) },
        { contract: donationCampaignListSchema },
      );
    },

    campaignExport(filter) {
      return callRpc(
        deps,
        'donation_campaign_export',
        { p_filter: campaignFilterJson(filter) },
        { audited: true, contract: donationCampaignExportSchema },
      );
    },

    setCampaignsEnabled(enabled) {
      return callRpc(
        deps,
        'donation_campaigns_set_enabled',
        { p_enabled: enabled },
        { audited: true, contract: donationCampaignSwitchSchema },
      );
    },
  };
}

/** The filter as the SQL reads it: only the keys that are set. */
export function campaignFilterJson(filter: CampaignFilter = {}): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  if (filter.chapterId) out.chapterId = filter.chapterId;
  if (filter.giving && filter.giving !== 'all') out.giving = filter.giving;
  if (filter.lastAfter) out.lastAfter = filter.lastAfter;
  if (filter.lastBefore) out.lastBefore = filter.lastBefore;
  if (filter.minTotalCents != null) out.minTotalCents = filter.minTotalCents;
  if (filter.maxTotalCents != null) out.maxTotalCents = filter.maxTotalCents;
  return out;
}
