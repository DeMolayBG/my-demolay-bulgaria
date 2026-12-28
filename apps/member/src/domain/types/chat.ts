import type { ID, ISODateTime, LocalizedText, PersonRef } from './common';

/**
 * Private messages and group chats (M2h.1, M2h.6, M2h.7). The shapes repeat the JSON of the chat
 * functions (supabase/migrations/20260101970050 and 970060; zod in supabase/contracts/chat.ts).
 */
export const CONVERSATION_KINDS = ['direct', 'chapter_group', 'national_group'] as const;
export type ConversationKind = (typeof CONVERSATION_KINDS)[number];

export const REPORT_REASONS = [
  'abuse',
  'harassment',
  'inappropriate_adult',
  'spam',
  'personal_data',
  'other',
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const HIDE_REASONS = ['abuse', 'harassment', 'spam', 'personal_data', 'other'] as const;
export type HideReason = (typeof HIDE_REASONS)[number];

export const MUTE_REASONS = ['abuse', 'harassment', 'spam', 'other'] as const;
export type MuteReason = (typeof MUTE_REASONS)[number];

/** Mute lengths offered to a moderator, in hours (1 hour, 1 day, 7 days, 30 days). */
export const MUTE_HOURS = [1, 24, 168, 720] as const;

export const REPORT_OUTCOMES = ['no_action', 'warned', 'member_suspended', 'referred'] as const;
export type ReportOutcome = (typeof REPORT_OUTCOMES)[number];

export type ReportStatus = 'open' | 'closed';

export interface ChatState {
  noticeAcked: boolean;
  unreadTotal: number;
}

export interface ConversationSummary {
  id: ID;
  kind: ConversationKind;
  /** The chapter of a chapter group; null for a direct conversation and the national group. */
  chapterId: ID | null;
  chapterName: LocalizedText | null;
  /** The other participant of a direct conversation; null for groups (or an erased member). */
  other: PersonRef | null;
  lastMessageAt: ISODateTime | null;
  /** Up to 80 characters of the last visible message; never of a hidden one. */
  preview: string | null;
  /** Unread messages from others, capped at 99. */
  unread: number;
}

export interface ChatMessage {
  /** Increasing per database; the keyset of the thread. */
  id: number;
  conversationId: ID;
  /** Null for an erased member ("Former member") and for a hidden message seen by a non-moderator. */
  sender: PersonRef | null;
  /** Null when the message is hidden and the viewer is neither a moderator nor its sender. */
  body: string | null;
  hidden: boolean;
  /** Moderators only. */
  hiddenReason: HideReason | null;
  createdAt: ISODateTime;
  mine: boolean;
}

export interface ConversationPage {
  conversation: ConversationSummary;
  /** Newest first. */
  messages: ChatMessage[];
  hasMore: boolean;
  canReport: boolean;
  canModerate: boolean;
  mutedUntil: ISODateTime | null;
  blockedByMe: boolean;
  reportedByMe: boolean;
}

export interface GroupMember {
  person: PersonRef;
  role: 'member' | 'advisor' | 'chairman';
  /** Shown to moderators only. */
  mutedUntil: ISODateTime | null;
}

export interface MuteResult {
  userId: ID;
  mutedUntil: ISODateTime | null;
}

export interface MessageReport {
  id: ID;
  conversationId: ID;
  kind: ConversationKind;
  chapterId: ID | null;
  chapterName: LocalizedText | null;
  messageId: number | null;
  reason: ReportReason;
  /** The reporter's note (up to 500 characters); never a message body. */
  note: string | null;
  status: ReportStatus;
  createdAt: ISODateTime;
  closedAt: ISODateTime | null;
  outcome: ReportOutcome | null;
  outcomeNote: string | null;
}

/** The audited read of a reported conversation (system administrators only). */
export interface ReportedConversation {
  report: MessageReport;
  /** The two participants of a direct conversation; empty for a group. */
  participants: PersonRef[];
  /** Newest first, hidden ones included and marked. */
  messages: ChatMessage[];
  hasMore: boolean;
}
