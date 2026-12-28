import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { repositories } from '@/data/registry';
import { idempotent } from '@/data/requestId';
import type { ID } from '@/domain';
import type { ChapterSetupGaps, SetupAnswerInput } from '@/domain/types/chapterSetup';

import { queryKeys } from './queryKeys';
import { invalidateDomains, type QueryOptions } from './utils';

/** An applied answer records an office: offices, roles and the audit move with it. */
const AFTER_SETUP_WRITE = ['chapterSetup', 'offices', 'roles', 'audit'] as const;

/** What the "About your chapter" step asks. Key: chapterSetup.gaps(chapterId) */
export function useChapterSetupGaps(
  chapterId: ID | null | undefined,
  options?: QueryOptions<ChapterSetupGaps>,
) {
  return useQuery({
    ...options,
    queryKey: queryKeys.chapterSetup.gaps(chapterId ?? ''),
    queryFn: () => repositories.chapterSetup.gaps(chapterId ?? ''),
    enabled: !!chapterId && (options?.enabled ?? true),
  });
}

export function useAnswerChapterSetup() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ chapterId, answers }: { chapterId: ID; answers: SetupAnswerInput[] }) =>
      idempotent(() => repositories.chapterSetup.answer(chapterId, answers)),
    onSuccess: () => invalidateDomains(client, [...AFTER_SETUP_WRITE]),
  });
}

export function useReviewChapterSetup() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ answerId, decision }: { answerId: ID; decision: 'apply' | 'reject' }) =>
      idempotent(() => repositories.chapterSetup.review(answerId, decision)),
    onSuccess: () => invalidateDomains(client, [...AFTER_SETUP_WRITE]),
  });
}

export function useDeferChapterSetup() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (chapterId: ID) => repositories.chapterSetup.defer(chapterId),
    onSuccess: () => invalidateDomains(client, ['chapterSetup']),
  });
}
