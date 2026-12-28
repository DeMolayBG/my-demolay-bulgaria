import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { repositories } from '@/data/registry';
import { idempotent } from '@/data/requestId';
import type {
  AudienceScope,
  ID,
  PollInput,
  PollTarget,
  PostEngagementInput,
  PushSubscriptionInput,
} from '@/domain';

import { queryKeys } from './queryKeys';
import { invalidateDomains, type QueryOptions } from './utils';

/**
 * Engagement (M2j): important posts, read confirmations, polls and phone notifications. Writes
 * refresh the posts, events and engagement caches.
 */

/** The weekly cap left for an audience (the composer shows it next to the "Important" switch). */
export function useImportantCap(scope: AudienceScope, chapterIds: readonly ID[], enabled = true) {
  return useQuery({
    queryKey: queryKeys.engagement.cap(scope, chapterIds),
    queryFn: () => repositories.engagement.importantCap(scope, [...chapterIds]),
    enabled,
  });
}

export function useSetPostEngagement() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ postId, input }: { postId: ID; input: PostEngagementInput }) =>
      idempotent(() => repositories.engagement.setPostEngagement(postId, input)),
    onSuccess: (post) => {
      client.setQueryData(queryKeys.posts.detail(post.id), post);
      return invalidateDomains(client, ['posts', 'engagement', 'notifications', 'audit']);
    },
  });
}

/** Counts for every reader, names for the author and the publishers. Key: engagement.ackStatus(postId) */
export function useAckStatus(postId: ID, enabled = true) {
  return useQuery({
    queryKey: queryKeys.engagement.ackStatus(postId),
    queryFn: () => repositories.engagement.ackStatus(postId),
    enabled,
  });
}

export function useAckPost() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (postId: ID) => repositories.engagement.ack(postId),
    onSuccess: () => invalidateDomains(client, ['posts', 'engagement']),
  });
}

export function useExportAcks() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (postId: ID) => idempotent(() => repositories.engagement.exportAcks(postId)),
    onSuccess: () => invalidateDomains(client, ['audit']),
  });
}

/** The reader's posts still waiting for a confirmation (the home card). */
export function usePendingAcks(
  options?: QueryOptions<Awaited<ReturnType<typeof repositories.engagement.pendingAcks>>>,
) {
  return useQuery({
    queryKey: queryKeys.engagement.pendingAcks(),
    queryFn: () => repositories.engagement.pendingAcks(),
    ...options,
  });
}

export function usePoll(target: PollTarget, targetId: ID, enabled = true) {
  return useQuery({
    queryKey: queryKeys.engagement.poll(target, targetId),
    queryFn: () => repositories.engagement.getPoll(target, targetId),
    enabled,
  });
}

function usePollMutation<V>(fn: (variables: V) => Promise<unknown>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => invalidateDomains(client, ['engagement', 'posts', 'events', 'audit']),
  });
}

export const useSavePoll = () =>
  usePollMutation(
    ({ target, targetId, input }: { target: PollTarget; targetId: ID; input: PollInput }) =>
      idempotent(() => repositories.engagement.savePoll(target, targetId, input)),
  );
export const useClosePoll = () =>
  usePollMutation((pollId: ID) => idempotent(() => repositories.engagement.closePoll(pollId)));
export const useVote = () =>
  usePollMutation(({ pollId, optionIds }: { pollId: ID; optionIds: ID[] }) =>
    repositories.engagement.vote(pollId, optionIds),
  );

/** Whether this device is registered for phone notifications. */
export function usePushStatus(endpoint: string | null, enabled = true) {
  return useQuery({
    queryKey: queryKeys.engagement.push(endpoint),
    queryFn: () => repositories.engagement.pushStatus(endpoint),
    enabled,
  });
}

export function usePushSubscribe() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (subscription: PushSubscriptionInput) =>
      repositories.engagement.pushSubscribe(subscription),
    onSuccess: () => invalidateDomains(client, ['engagement']),
  });
}

export function usePushUnsubscribe() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (endpoint: string) => repositories.engagement.pushUnsubscribe(endpoint),
    onSuccess: () => invalidateDomains(client, ['engagement']),
  });
}

export function usePushTest() {
  return useMutation({ mutationFn: () => repositories.engagement.pushTest() });
}
