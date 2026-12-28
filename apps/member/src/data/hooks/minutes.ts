import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { repositories } from '@/data/registry';
import { idempotent } from '@/data/requestId';
import type { ID } from '@/domain';
import type {
  AbsenceFlag,
  Minutes,
  MinutesInput,
  MinutesQuery,
  MinutesSummary,
} from '@/domain/types/minutes';

import { queryKeys } from './queryKeys';
import { invalidateDomains, type QueryOptions } from './utils';

/** A minutes write can move attendance, flags and what the Offices panel may record from. */
const AFTER_MINUTES_WRITE = ['minutes', 'offices', 'events', 'notifications', 'audit'] as const;

/** Minutes the caller may see, newest first. Key: minutes.list(query) */
export function useMinutesList(
  query: MinutesQuery | null,
  options?: QueryOptions<MinutesSummary[]>,
) {
  return useQuery({
    ...options,
    queryKey: queryKeys.minutes.list(query ?? {}),
    queryFn: () => repositories.minutes.list(query ?? {}),
    enabled: !!query && (options?.enabled ?? true),
  });
}

/** One minutes; the ballot names only for `minutes.ballot.read`. Key: minutes.detail(id) */
export function useMinutes(minutesId: ID | null | undefined, options?: QueryOptions<Minutes>) {
  return useQuery({
    ...options,
    queryKey: queryKeys.minutes.detail(minutesId ?? ''),
    queryFn: () => repositories.minutes.get(minutesId ?? ''),
    enabled: !!minutesId && (options?.enabled ?? true),
  });
}

/** Open 317.9 flags of a chapter (recorders and admins). Key: minutes.flags(chapterId) */
export function useAbsenceFlags(
  chapterId: ID | null | undefined,
  options?: QueryOptions<AbsenceFlag[]>,
) {
  return useQuery({
    ...options,
    queryKey: queryKeys.minutes.flags(chapterId ?? ''),
    queryFn: () => repositories.minutes.absenceFlags(chapterId ?? ''),
    enabled: !!chapterId && (options?.enabled ?? true),
  });
}

function useMinutesMutation<TVars, TResult>(run: (vars: TVars) => Promise<TResult>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (vars: TVars) => idempotent(() => run(vars)),
    onSuccess: () => invalidateDomains(client, [...AFTER_MINUTES_WRITE]),
  });
}

export function useSaveMinutes() {
  return useMinutesMutation(
    ({
      minutesId,
      chapterId,
      input,
    }: {
      minutesId: ID | null;
      chapterId: ID;
      input: MinutesInput;
    }) => repositories.minutes.save(minutesId, chapterId, input),
  );
}

export function useSubmitMinutes() {
  return useMinutesMutation((minutesId: ID) => repositories.minutes.submit(minutesId));
}

export function useReturnMinutes() {
  return useMinutesMutation(({ minutesId, note }: { minutesId: ID; note: string }) =>
    repositories.minutes.returnToDraft(minutesId, note),
  );
}

export function useApproveMinutes() {
  return useMinutesMutation((minutesId: ID) => repositories.minutes.approve(minutesId));
}

export function useReopenMinutes() {
  return useMinutesMutation(({ minutesId, reason }: { minutesId: ID; reason: string }) =>
    repositories.minutes.reopen(minutesId, reason),
  );
}

export function useApproveExcuse() {
  return useMinutesMutation(({ attendanceId, note }: { attendanceId: ID; note: string | null }) =>
    repositories.minutes.approveExcuse(attendanceId, note),
  );
}
