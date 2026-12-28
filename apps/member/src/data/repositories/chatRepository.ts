import type {
  ChatMessage,
  ChatState,
  ConversationPage,
  ConversationSummary,
  GroupMember,
  HideReason,
  ID,
  MessageReport,
  MuteReason,
  MuteResult,
  PersonRef,
  ReportedConversation,
  ReportOutcome,
  ReportReason,
  ReportStatus,
} from '@/domain';

/**
 * Private messages and group chats (M2h.6), and the reports queue of the system administrators
 * (M2h.7). SQL is the source of truth (supabase/migrations/20260101970050 and 970060); the mock
 * repeats every rule in the same order with the same error keys. A conversation the caller may not
 * read is NotFoundError (never forbidden). Nothing here returns a message body to anyone but the
 * participants, the group's members and moderators, and (through `readReported`, audited) the
 * reviewers of a report.
 */
export interface ChatRepository {
  /** POST rpc/chat_state — whether the safe-messaging notice was accepted, and the unread total. */
  state(): Promise<ChatState>;
  /** POST rpc/chat_ack_notice — accepts the notice; needed before starting or sending. */
  ackNotice(): Promise<ChatState>;
  /** POST rpc/list_conversations — direct conversations and groups, newest activity first, at most 100. */
  list(): Promise<ConversationSummary[]>;
  /** POST rpc/get_conversation — newest first, keyset by message id; moves the read pointer. */
  get(conversationId: ID, before?: number): Promise<ConversationPage>;
  /** POST rpc/mark_conversation_read — the pointer moves forward only. */
  markRead(conversationId: ID, upTo: number): Promise<void>;
  /**
   * POST rpc/start_direct — opens or creates the pair's conversation under the rule table.
   * @throws ForbiddenError `chatDb.errors.cannotStart` for a forbidden pair or a block (never told apart).
   * @throws ConflictError `chatDb.errors.noticeNeeded`, `chatDb.errors.rateLimited` (20 a day).
   */
  startDirect(userId: ID): Promise<ConversationSummary>;
  /**
   * POST rpc/send_message — plain text, 1 to 2000 characters.
   * @throws ForbiddenError `chatDb.errors.cannotSend` (a block, either way) or `chatDb.errors.muted`.
   */
  send(conversationId: ID, body: string): Promise<ChatMessage>;
  /** People the caller may start a conversation with (the rule table), filtered by `query`, at most 20. */
  searchPeople(query: string): Promise<PersonRef[]>;
  block(userId: ID): Promise<void>;
  unblock(userId: ID): Promise<void>;
  blocks(): Promise<PersonRef[]>;
  /** POST rpc/report_conversation — at most three open reports per reporter. Audited. */
  report(
    conversationId: ID,
    reason: ReportReason,
    note?: string,
    messageId?: number,
  ): Promise<MessageReport>;
  /** POST rpc/group_members — the derived members of a group; moderators also see who is muted. */
  groupMembers(conversationId: ID): Promise<GroupMember[]>;
  /** POST rpc/hide_message — group messages only, by the group's moderators. Audited. */
  hide(messageId: number, reason: HideReason): Promise<ChatMessage>;
  unhide(messageId: number): Promise<ChatMessage>;
  /** POST rpc/mute_member — 1 to 720 hours; never the moderator or a system administrator. Audited. */
  mute(conversationId: ID, userId: ID, hours: number, reason: MuteReason): Promise<MuteResult>;
  unmute(conversationId: ID, userId: ID): Promise<MuteResult>;
  /** POST rpc/reports_list — chat.report.review only; never a message body. */
  reports(status: ReportStatus | 'all'): Promise<MessageReport[]>;
  /** POST rpc/report_read_conversation — THE audited read: one audit entry per call. */
  readReported(reportId: ID, before?: number): Promise<ReportedConversation>;
  /** POST rpc/report_close — needs an open report; notifies the reporter without the outcome. */
  closeReport(reportId: ID, outcome: ReportOutcome, note?: string): Promise<MessageReport>;
}
