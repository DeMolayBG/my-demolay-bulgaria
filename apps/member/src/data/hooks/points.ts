import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { repositories } from '@/data/registry';
import { idempotent } from '@/data/requestId';
import type {
  ID,
  ISODate,
  PointsActivityCode,
  PointsCatalogueInput,
  PointsCategoryCode,
  PointsEventActivity,
  PointsProposalInput,
  PointsTactic,
} from '@/domain';

import { queryKeys } from './queryKeys';
import { invalidateDomains } from './utils';

/**
 * Brothers' points (M2k). Reads are keyed under `points`; every write refreshes the whole points cache (a recorded
 * entry changes the table, the person, the console, the cycles and the terms at once) plus the audit and the
 * notifications. While the feature is off every read but the status refuses, so screens ask the status first.
 */

export function usePointsStatus(enabled = true) {
  return useQuery({
    queryKey: queryKeys.points.status(),
    queryFn: () => repositories.points.status(),
    enabled,
    staleTime: 60_000,
  });
}

export function usePointsCatalogue(enabled = true) {
  return useQuery({
    queryKey: queryKeys.points.catalogue(),
    queryFn: () => repositories.points.catalogue(),
    enabled,
  });
}

export function useChapterPoints(chapterId: ID | null, termId: ID | null, enabled = true) {
  return useQuery({
    queryKey: queryKeys.points.table(chapterId ?? '', termId),
    queryFn: () => repositories.points.chapterTable(chapterId ?? '', termId),
    enabled: enabled && !!chapterId,
  });
}

export function usePersonPoints(subjectId: ID | null, termId: ID | null, enabled = true) {
  return useQuery({
    queryKey: queryKeys.points.person(subjectId, termId),
    queryFn: () => repositories.points.person(subjectId, termId),
    enabled,
  });
}

export function usePointsTerms(chapterId: ID | null, enabled = true) {
  return useQuery({
    queryKey: queryKeys.points.terms(chapterId ?? ''),
    queryFn: () => repositories.points.chapterTerms(chapterId ?? ''),
    enabled: enabled && !!chapterId,
  });
}

export function usePointsNational(enabled = true) {
  return useQuery({
    queryKey: queryKeys.points.national(),
    queryFn: () => repositories.points.nationalOverview(),
    enabled,
  });
}

export function usePointsMyRole(chapterId: ID | null, enabled = true) {
  return useQuery({
    queryKey: queryKeys.points.myRole(chapterId ?? ''),
    queryFn: () => repositories.points.myRole(chapterId ?? ''),
    enabled: enabled && !!chapterId,
  });
}

export function usePointsConsole(chapterId: ID | null, enabled = true) {
  return useQuery({
    queryKey: queryKeys.points.console(chapterId ?? ''),
    queryFn: () => repositories.points.console(chapterId ?? ''),
    enabled: enabled && !!chapterId,
  });
}

export function usePointsSuggestions(chapterId: ID | null, enabled = true) {
  return useQuery({
    queryKey: queryKeys.points.suggestions(chapterId ?? ''),
    queryFn: () => repositories.points.suggestions(chapterId ?? ''),
    enabled: enabled && !!chapterId,
  });
}

export function usePointsProposals(chapterId: ID | null, enabled = true) {
  return useQuery({
    queryKey: queryKeys.points.proposals(chapterId ?? ''),
    queryFn: () => repositories.points.proposals(chapterId ?? ''),
    enabled: enabled && !!chapterId,
  });
}

export function usePointsInactive(chapterId: ID | null, enabled = true) {
  return useQuery({
    queryKey: queryKeys.points.inactive(chapterId ?? ''),
    queryFn: () => repositories.points.inactive(chapterId ?? ''),
    enabled: enabled && !!chapterId,
  });
}

export function useWeekPlan(chapterId: ID | null, weekStart: ISODate, enabled = true) {
  return useQuery({
    queryKey: queryKeys.points.weekPlan(chapterId ?? '', weekStart),
    queryFn: () => repositories.points.weekPlan(chapterId ?? '', weekStart),
    enabled: enabled && !!chapterId,
  });
}

export function usePointsCycles(chapterId: ID | null, enabled = true) {
  return useQuery({
    queryKey: queryKeys.points.cycles(chapterId ?? ''),
    queryFn: () => repositories.points.cycles(chapterId ?? ''),
    enabled: enabled && !!chapterId,
  });
}

export function usePointsLeadLag(chapterId: ID | null, enabled = true) {
  return useQuery({
    queryKey: queryKeys.points.leadLag(chapterId ?? ''),
    queryFn: () => repositories.points.leadLag(chapterId ?? ''),
    enabled: enabled && !!chapterId,
  });
}

export function useEventPointsActivity(eventId: ID | null, enabled = true) {
  return useQuery({
    queryKey: queryKeys.points.eventActivity(eventId ?? ''),
    queryFn: () => repositories.points.eventActivity(eventId ?? ''),
    enabled: enabled && !!eventId,
  });
}

/** A points write: idempotent, then the points, audit and notification caches refresh. */
function usePointsWrite<V, R>(fn: (variables: V) => Promise<R>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (variables: V) => idempotent(() => fn(variables)),
    onSuccess: () => invalidateDomains(client, ['points', 'audit', 'notifications']),
  });
}

export function useSetPointsEnabled() {
  return usePointsWrite((enabled: boolean) => repositories.points.setEnabled(enabled));
}

export function useSetPointsCatalogue() {
  return usePointsWrite(
    (v: { code: PointsCategoryCode; input: PointsCatalogueInput; reason: string }) =>
      repositories.points.setCatalogue(v.code, v.input, v.reason),
  );
}

export function useRecordPoints() {
  return usePointsWrite(
    (input: {
      subjectId: ID;
      categoryCode: PointsActivityCode;
      activityDate: ISODate;
      reason: string;
    }) => repositories.points.record(input),
  );
}

export function useAwardDiscretion() {
  return usePointsWrite(
    (input: { subjectId: ID; points: number; activityDate: ISODate; reason: string }) =>
      repositories.points.awardDiscretion(input),
  );
}

export function useReversePoints() {
  return usePointsWrite((v: { entryId: ID; reason: string }) =>
    repositories.points.reverse(v.entryId, v.reason),
  );
}

export function useProposePoints() {
  return usePointsWrite((input: PointsProposalInput) => repositories.points.propose(input));
}

export function useVotePoints() {
  return usePointsWrite(
    (v: {
      proposalId: ID;
      vote: 'approve' | 'reject';
      seat?: 'mc' | 'sc' | 'jc' | 'scribe';
      reason?: string;
    }) =>
      repositories.points.vote(v.proposalId, v.vote, {
        ...(v.seat ? { seat: v.seat } : {}),
        ...(v.reason ? { reason: v.reason } : {}),
      }),
  );
}

export function useWithdrawProposal() {
  return usePointsWrite((proposalId: ID) => repositories.points.withdraw(proposalId));
}

export function useClosePointsMonth() {
  return usePointsWrite((v: { chapterId: ID; month: ISODate }) =>
    repositories.points.closeMonth(v.chapterId, v.month),
  );
}

export function useAdminApplyPoints() {
  return usePointsWrite((input: PointsProposalInput) => repositories.points.adminApply(input));
}

export function useMarkContacted() {
  return usePointsWrite((subjectId: ID) => repositories.points.markContacted(subjectId));
}

export function useSetWeekPlan() {
  return usePointsWrite((v: { chapterId: ID; weekStart: ISODate; tactics: PointsTactic[] }) =>
    repositories.points.setWeekPlan(v.chapterId, v.weekStart, v.tactics),
  );
}

export function useSetEventPointsActivity() {
  return usePointsWrite((v: { eventId: ID; activity: PointsEventActivity | null }) =>
    repositories.points.setEventActivity(v.eventId, v.activity),
  );
}
