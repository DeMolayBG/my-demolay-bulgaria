import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { repositories } from '@/data/registry';
import type {
  HideReason,
  ID,
  MuteReason,
  ReportOutcome,
  ReportReason,
  ReportStatus,
} from '@/domain';

import { queryKeys } from './queryKeys';

/**
 * Messages (M2h.6) and the reports queue (M2h.7). Delivery is by polling (DECISIONS M2h, 4): the
 * open thread every 10 s and the list every 30 s; React Query pauses both while the tab is hidden
 * (refetchIntervalInBackground stays false). A Realtime channel is a follow-up.
 */
export const THREAD_POLL_MS = 10_000;
export const LIST_POLL_MS = 30_000;

export function useChatState() {
  return useQuery({
    queryKey: queryKeys.chat.state(),
    queryFn: () => repositories.chat.state(),
    refetchInterval: LIST_POLL_MS,
    refetchIntervalInBackground: false,
  });
}

export function useConversations() {
  return useQuery({
    queryKey: queryKeys.chat.list(),
    queryFn: () => repositories.chat.list(),
    refetchInterval: LIST_POLL_MS,
    refetchIntervalInBackground: false,
  });
}

export function useConversation(conversationId: ID | null) {
  return useQuery({
    queryKey: queryKeys.chat.thread(conversationId ?? ''),
    queryFn: () => repositories.chat.get(conversationId!),
    enabled: !!conversationId,
    refetchInterval: THREAD_POLL_MS,
    refetchIntervalInBackground: false,
  });
}

/**
 * An older page of a thread (keyset by message id), loaded on request; the polled first page
 * stays in the thread query.
 */
export function useOlderMessages() {
  return useMutation({
    mutationFn: (vars: { conversationId: ID; before: number }) =>
      repositories.chat.get(vars.conversationId, vars.before),
  });
}

export function useGroupMembers(conversationId: ID | null, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.chat.members(conversationId ?? ''),
    queryFn: () => repositories.chat.groupMembers(conversationId!),
    enabled: !!conversationId && enabled,
  });
}

export function useChatPeople(query: string) {
  const q = query.trim();
  return useQuery({
    queryKey: queryKeys.chat.people(q),
    queryFn: () => repositories.chat.searchPeople(q),
    enabled: q.length >= 2,
  });
}

export function useChatBlocks() {
  return useQuery({
    queryKey: queryKeys.chat.blocks(),
    queryFn: () => repositories.chat.blocks(),
  });
}

/** Every chat write refreshes the chat queries (list, open thread, state). */
function useChatMutation<TVars, TResult>(fn: (vars: TVars) => Promise<TResult>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => client.invalidateQueries({ queryKey: queryKeys.chat.all }),
  });
}

export const useAckChatNotice = () => useChatMutation(() => repositories.chat.ackNotice());
export const useStartDirect = () =>
  useChatMutation((userId: ID) => repositories.chat.startDirect(userId));
export const useSendChatMessage = () =>
  useChatMutation((vars: { conversationId: ID; body: string }) =>
    repositories.chat.send(vars.conversationId, vars.body),
  );
export const useBlockUser = () => useChatMutation((userId: ID) => repositories.chat.block(userId));
export const useUnblockUser = () =>
  useChatMutation((userId: ID) => repositories.chat.unblock(userId));
export const useReportConversation = () =>
  useChatMutation(
    (vars: { conversationId: ID; reason: ReportReason; note?: string; messageId?: number }) =>
      repositories.chat.report(vars.conversationId, vars.reason, vars.note, vars.messageId),
  );
export const useHideMessage = () =>
  useChatMutation((vars: { messageId: number; reason: HideReason }) =>
    repositories.chat.hide(vars.messageId, vars.reason),
  );
export const useUnhideMessage = () =>
  useChatMutation((messageId: number) => repositories.chat.unhide(messageId));
export const useMuteMember = () =>
  useChatMutation((vars: { conversationId: ID; userId: ID; hours: number; reason: MuteReason }) =>
    repositories.chat.mute(vars.conversationId, vars.userId, vars.hours, vars.reason),
  );
export const useUnmuteMember = () =>
  useChatMutation((vars: { conversationId: ID; userId: ID }) =>
    repositories.chat.unmute(vars.conversationId, vars.userId),
  );

export function useMessageReports(status: ReportStatus | 'all') {
  return useQuery({
    queryKey: queryKeys.chat.reports(status),
    queryFn: () => repositories.chat.reports(status),
  });
}

/**
 * The audited read of a reported conversation: runs only when the reviewer presses the button
 * (`mutateAsync`), never on render, and is never cached, so each reading is one audit entry.
 */
export function useReadReported() {
  return useMutation({
    mutationFn: (vars: { reportId: ID; before?: number }) =>
      repositories.chat.readReported(vars.reportId, vars.before),
  });
}

export const useCloseReport = () =>
  useChatMutation((vars: { reportId: ID; outcome: ReportOutcome; note?: string }) =>
    repositories.chat.closeReport(vars.reportId, vars.outcome, vars.note),
  );
