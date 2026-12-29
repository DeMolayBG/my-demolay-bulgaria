import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { repositories } from '@/data/registry';
import { idempotent } from '@/data/requestId';
import type { ID } from '@/domain';
import type { DonationKind, DonationReportQuery } from '@/domain/types/donations';

import { queryKeys } from './queryKeys';
import { invalidateDomains, type QueryOptions } from './utils';

/**
 * Donations (owner, 2026-12-29). Any write invalidates the donation queries and the audit log. The checkout prepares the
 * session on the server (which fixes the amount) and then asks for the hosted page; the amount is never sent with it.
 */
const AFFECTED = ['donations', 'audit'] as const;

/** The own page. Key: donations.my() */
export function useMyDonations(
  options?: QueryOptions<Awaited<ReturnType<typeof repositories.donations.my>>>,
) {
  return useQuery({
    queryKey: queryKeys.donations.my(),
    queryFn: () => repositories.donations.my(),
    ...options,
  });
}

export function useStartDonation() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (variables: { kind: DonationKind; amountCents: number }) => {
      const prepared = await idempotent(() =>
        repositories.donations.checkoutPrepare(variables.kind, variables.amountCents),
      );
      const { url } = await repositories.donations.startCheckout(prepared.sessionId);
      return { ...prepared, url };
    },
    onSuccess: () => invalidateDomains(client, [...AFFECTED]),
  });
}

export function useCancelMonthlyDonation() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (subscriptionId: ID) => repositories.donations.cancelMonthly(subscriptionId),
    onSuccess: () => invalidateDomains(client, [...AFFECTED]),
  });
}

/** The totals for payment.read.all holders. Key: donations.report(query) */
export function useDonationReport(
  query?: DonationReportQuery,
  options?: QueryOptions<Awaited<ReturnType<typeof repositories.donations.report>>>,
) {
  return useQuery({
    queryKey: queryKeys.donations.report(query),
    queryFn: () => repositories.donations.report(query),
    ...options,
  });
}
