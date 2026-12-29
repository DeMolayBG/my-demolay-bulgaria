import {
  donationCheckoutSchema,
  donationMySchema,
  donationReportSchema,
} from '@db/contracts/donations';
import {
  donationCancelResponseSchema,
  paymentCheckoutResponseSchema,
} from '@db/contracts/functions';

import { NotFoundError } from '@/data/errors';
import type { DonationRepository } from '@/data/repositories';
import type { ID } from '@/domain';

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
  };
}
