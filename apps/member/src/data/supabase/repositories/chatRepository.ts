import {
  blockListSchema,
  chatMessageSchema,
  chatStateSchema,
  conversationListSchema,
  conversationPageSchema,
  conversationSummarySchema,
  groupMembersSchema,
  messageReportSchema,
  muteResultSchema,
  reportListSchema,
  reportedConversationSchema,
} from '@db/contracts/chat';

import type { ChatRepository } from '@/data/repositories';

import { callRpc, type SupabaseDeps } from '../rpc';

/**
 * Supabase implementation of `ChatRepository` (M2h) over the chat functions of
 * 20260101970050_chat_rpcs.sql and 20260101970060_chat_reports_moderation.sql. SQL applies every
 * rule; the request id goes with each audited or replayable call.
 */
export function createSupabaseChatRepository(deps: SupabaseDeps): ChatRepository {
  const conversation = (id: string) => ({ entity: { type: 'conversation', id } });
  return {
    async state() {
      return callRpc(deps, 'chat_state', {}, { contract: chatStateSchema });
    },
    async ackNotice() {
      return callRpc(deps, 'chat_ack_notice', {}, { contract: chatStateSchema });
    },
    async list() {
      return callRpc(deps, 'list_conversations', {}, { contract: conversationListSchema });
    },
    async get(conversationId, before) {
      return callRpc(
        deps,
        'get_conversation',
        { p_id: conversationId, p_before: before ?? null, p_limit: 50 },
        { contract: conversationPageSchema, ...conversation(conversationId) },
      );
    },
    async markRead(conversationId, upTo) {
      await callRpc(
        deps,
        'mark_conversation_read',
        { p_id: conversationId, p_up_to: upTo },
        conversation(conversationId),
      );
    },
    async startDirect(userId) {
      return callRpc(
        deps,
        'start_direct',
        { p_user: userId },
        { contract: conversationSummarySchema, audited: true },
      );
    },
    async send(conversationId, body) {
      return callRpc(
        deps,
        'send_message',
        { p_conversation: conversationId, p_body: body },
        { contract: chatMessageSchema, audited: true, ...conversation(conversationId) },
      );
    },
    async searchPeople(query) {
      return callRpc(deps, 'chat_people', { p_query: query }, { contract: blockListSchema });
    },
    async block(userId) {
      await callRpc(deps, 'block_user', { p_user: userId });
    },
    async unblock(userId) {
      await callRpc(deps, 'unblock_user', { p_user: userId });
    },
    async blocks() {
      return callRpc(deps, 'list_blocks', {}, { contract: blockListSchema });
    },
    async report(conversationId, reason, note, messageId) {
      return callRpc(
        deps,
        'report_conversation',
        {
          p_conversation: conversationId,
          p_message_id: messageId ?? null,
          p_reason: reason,
          p_note: note ?? null,
        },
        { contract: messageReportSchema, audited: true, ...conversation(conversationId) },
      );
    },
    async groupMembers(conversationId) {
      return callRpc(
        deps,
        'group_members',
        { p_conversation: conversationId },
        { contract: groupMembersSchema, ...conversation(conversationId) },
      );
    },
    async hide(messageId, reason) {
      return callRpc(
        deps,
        'hide_message',
        { p_message: messageId, p_reason: reason },
        { contract: chatMessageSchema, audited: true },
      );
    },
    async unhide(messageId) {
      return callRpc(
        deps,
        'unhide_message',
        { p_message: messageId },
        { contract: chatMessageSchema, audited: true },
      );
    },
    async mute(conversationId, userId, hours, reason) {
      return callRpc(
        deps,
        'mute_member',
        { p_conversation: conversationId, p_user: userId, p_hours: hours, p_reason: reason },
        { contract: muteResultSchema, audited: true },
      );
    },
    async unmute(conversationId, userId) {
      return callRpc(
        deps,
        'unmute_member',
        { p_conversation: conversationId, p_user: userId },
        { contract: muteResultSchema, audited: true },
      );
    },
    async reports(status) {
      return callRpc(deps, 'reports_list', { p_status: status }, { contract: reportListSchema });
    },
    async readReported(reportId, before) {
      return callRpc(
        deps,
        'report_read_conversation',
        { p_report: reportId, p_before: before ?? null, p_limit: 100 },
        { contract: reportedConversationSchema, entity: { type: 'message_report', id: reportId } },
      );
    },
    async closeReport(reportId, outcome, note) {
      return callRpc(
        deps,
        'report_close',
        { p_report: reportId, p_outcome: outcome, p_note: note ?? null },
        {
          contract: messageReportSchema,
          audited: true,
          entity: { type: 'message_report', id: reportId },
        },
      );
    },
  };
}
