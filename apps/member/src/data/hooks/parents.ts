import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { repositories } from '@/data/registry';
import { idempotent } from '@/data/requestId';
import type {
  ID,
  MinorPushControl,
  ParentPost,
  ParentPostInput,
  PendingParentPosts,
  PushSwitchCategory,
} from '@/domain';

import { queryKeys } from './queryKeys';
import { invalidateDomains, type QueryOptions } from './utils';

const PAGE = 20;

/** The published parents' feed, newest first, paged by `nextBefore` (M2g.9). Key: parents.feed() */
export function useParentFeed() {
  return useInfiniteQuery({
    queryKey: queryKeys.parents.feed(),
    queryFn: ({ pageParam }) => repositories.parents.listPosts(pageParam, PAGE),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextBefore,
  });
}

/** One parents' post the caller may read (its own page, `/parents?post=`). Key: parents.post(id) */
export function useParentPost(id: ID | null, options?: QueryOptions<ParentPost>) {
  return useQuery({
    queryKey: queryKeys.parents.post(id ?? ''),
    queryFn: () => repositories.parents.get(id ?? ''),
    enabled: !!id,
    ...options,
  });
}

/** The author's own posts with the reject reason. Key: parents.mine() */
export function useMyParentPosts(options?: QueryOptions<ParentPost[]>) {
  return useQuery({
    queryKey: queryKeys.parents.mine(),
    queryFn: () => repositories.parents.listMine(),
    ...options,
  });
}

/** The moderators' queue. Key: parents.pending() */
export function usePendingParentPosts(options?: QueryOptions<PendingParentPosts>) {
  return useQuery({
    queryKey: queryKeys.parents.pending(),
    queryFn: () => repositories.parents.listPending(),
    ...options,
  });
}

function useParentCommand<V>(fn: (variables: V) => Promise<ParentPost>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => invalidateDomains(client, ['parents', 'audit', 'notifications']),
  });
}

export const useSubmitParentPost = () =>
  useParentCommand((input: ParentPostInput) =>
    idempotent(() => repositories.parents.submit(input)),
  );
export const useWithdrawParentPost = () =>
  useParentCommand((id: ID) => idempotent(() => repositories.parents.withdraw(id)));
export const useApproveParentPost = () =>
  useParentCommand((id: ID) => idempotent(() => repositories.parents.approve(id)));
export const useRejectParentPost = () =>
  useParentCommand(({ id, reason }: { id: ID; reason: string }) =>
    idempotent(() => repositories.parents.reject(id, reason)),
  );

/** A parent's phone-notification switches for linked minors (M2j decision 7). Key: parents.minorPush() */
export function useMinorPushList(options?: QueryOptions<MinorPushControl[]>) {
  return useQuery({
    queryKey: queryKeys.parents.minorPush(),
    queryFn: () => repositories.parents.minorPushList(),
    ...options,
  });
}

export function useSetMinorPush() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (vars: {
      childId: ID;
      allOff: boolean;
      offCategories: readonly PushSwitchCategory[];
    }) =>
      idempotent(() =>
        repositories.parents.setMinorPush(vars.childId, vars.allOff, vars.offCategories),
      ),
    onSuccess: () => invalidateDomains(client, ['parents', 'audit', 'engagement']),
  });
}
