import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { repositories } from '@/data/registry';
import type { CommentSubjectType, HideReason, ID } from '@/domain';

import { queryKeys } from './queryKeys';

/**
 * Comments on a post (M2h.8). Pages load newest first by cursor and are shown oldest first; "Load
 * more" fetches the older page before the first comment shown.
 */
export function useComments(subjectType: CommentSubjectType, subjectId: ID) {
  return useInfiniteQuery({
    queryKey: queryKeys.comments.list(subjectType, subjectId),
    queryFn: ({ pageParam }) => repositories.comments.list(subjectType, subjectId, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.hasMore ? last.items[0]?.createdAt : undefined),
  });
}

export function useCommentCounts(subjectType: CommentSubjectType, ids: readonly ID[]) {
  return useQuery({
    queryKey: queryKeys.comments.counts(subjectType, ids),
    queryFn: () => repositories.comments.counts(subjectType, [...ids]),
    enabled: ids.length > 0,
  });
}

function useCommentMutation<TVars, TResult>(fn: (vars: TVars) => Promise<TResult>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => client.invalidateQueries({ queryKey: queryKeys.comments.all }),
  });
}

export const useAddComment = (subjectType: CommentSubjectType, subjectId: ID) =>
  useCommentMutation((body: string) => repositories.comments.add(subjectType, subjectId, body));
export const useDeleteComment = () =>
  useCommentMutation((id: ID) => repositories.comments.remove(id));
export const useHideComment = () =>
  useCommentMutation((vars: { id: ID; reason: HideReason }) =>
    repositories.comments.hide(vars.id, vars.reason),
  );
export const useUnhideComment = () =>
  useCommentMutation((id: ID) => repositories.comments.unhide(id));
