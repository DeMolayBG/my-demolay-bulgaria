import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { repositories } from '@/data/registry';
import { idempotent } from '@/data/requestId';
import type { ID } from '@/domain';
import type {
  CampaignFilter,
  DonationKind,
  DonationPreferences,
  DonationReportQuery,
  TransferInput,
} from '@/domain/types/donations';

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
    mutationFn: async (variables: {
      kind: DonationKind;
      amountCents: number;
      /** The donor's choices, saved first when they changed (follow-up 2026-12-29). */
      preferences?: DonationPreferences;
    }) => {
      if (variables.preferences) {
        const choices = variables.preferences;
        await idempotent(() => repositories.donations.setPreferences(choices));
      }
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

/** The own choices (named to the treasurer, receipts). */
export function useSetDonationPreferences() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (preferences: DonationPreferences) =>
      idempotent(() => repositories.donations.setPreferences(preferences)),
    onSuccess: () => invalidateDomains(client, [...AFFECTED]),
  });
}

/** The receipt of an own gift: issued once, then the same. */
export function useIssueDonationReceipt() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (paymentId: ID) => idempotent(() => repositories.donations.issueReceipt(paymentId)),
    onSuccess: () => invalidateDomains(client, [...AFFECTED]),
  });
}

/** The own receipt of one gift. Key: donations.receipt(id) */
export function useDonationReceipt(paymentId: ID | undefined) {
  return useQuery({
    queryKey: queryKeys.donations.receipt(paymentId ?? ''),
    queryFn: () => repositories.donations.receipt(paymentId ?? ''),
    enabled: !!paymentId,
  });
}

/** The fundraising-contact consent (give or withdraw). */
export function useSetCampaignConsent() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (granted: boolean) =>
      idempotent(() => repositories.donations.setCampaignConsent(granted)),
    onSuccess: () => invalidateDomains(client, [...AFFECTED]),
  });
}

/** Accounts a national recorder can book a transfer for (two characters at least). */
export function useDonorSearch(query: string, enabled = true) {
  const q = query.trim();
  return useQuery({
    queryKey: queryKeys.donations.donors(q),
    queryFn: () => repositories.donations.searchDonors(q),
    enabled: enabled && q.length >= 2,
  });
}

export function useRecordDonationTransfer() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: TransferInput) =>
      idempotent(() => repositories.donations.recordTransfer(input)),
    onSuccess: () => invalidateDomains(client, [...AFFECTED, 'notifications']),
  });
}

/** The campaign list (national payment.read.all). Key: donations.campaigns(filter) */
export function useCampaignList(filter?: CampaignFilter) {
  return useQuery({
    queryKey: queryKeys.donations.campaigns(filter),
    queryFn: () => repositories.donations.campaignList(filter),
  });
}

/** The audited export of the campaign list (the screen builds the CSV). */
export function useExportCampaignList() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (filter?: CampaignFilter) =>
      idempotent(() => repositories.donations.campaignExport(filter)),
    onSuccess: () => invalidateDomains(client, ['audit']),
  });
}

/** The switch of the campaign list and the consent (system.manage). */
export function useSetCampaignsEnabled() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (enabled: boolean) =>
      idempotent(() => repositories.donations.setCampaignsEnabled(enabled)),
    onSuccess: () => invalidateDomains(client, [...AFFECTED]),
  });
}
