import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { repositories } from '@/data/registry';
import { idempotent } from '@/data/requestId';
import type {
  DemIdPendingRow,
  DemIdSetInput,
  VerificationDecisionInput,
  VerificationRequestView,
} from '@/domain';

import { queryKeys } from './queryKeys';
import { invalidateDomains, type QueryOptions } from './utils';

/**
 * Pending accounts awaiting verification (account.verify). Key: verifications.list()
 * Every read is audited by the database (it shows email, phone and birth date), so the list is not
 * refetched on window focus and stays fresh for a long time.
 */
export function useVerificationQueue(options?: QueryOptions<VerificationRequestView[]>) {
  return useQuery({
    queryKey: queryKeys.verifications.list(),
    queryFn: () => repositories.verifications.list(),
    refetchOnWindowFocus: false,
    staleTime: 10 * 60_000,
    ...options,
  });
}

/** Approve or reject a pending account. */
export function useDecideVerification() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: VerificationDecisionInput) =>
      idempotent(() => repositories.verifications.decide(input)),
    onSuccess: () =>
      invalidateDomains(client, ['verifications', 'members', 'chapters', 'notifications', 'audit']),
  });
}

/** Accounts with no DeM ID yet ("DeM ID pending", owner 2027-01-02), for national staff. Key: verifications.demIdPending() */
export function useDemIdPending(options?: QueryOptions<DemIdPendingRow[]>) {
  return useQuery({
    queryKey: queryKeys.verifications.demIdPending(),
    queryFn: () => repositories.verifications.listDemIdPending(),
    ...options,
  });
}

/** Adds the DeM ID DeMolay International issued to a "DeM ID pending" account (audited). */
export function useSetDemId() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: DemIdSetInput) =>
      idempotent(() => repositories.verifications.setDemId(input)),
    onSuccess: () =>
      invalidateDomains(client, ['verifications', 'members', 'people', 'dues', 'audit']),
  });
}
