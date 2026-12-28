import { z } from 'zod';

import { personRefSchema } from './foundation';

/**
 * Chat contracts (M2h.1, written against `20260101970050_chat_rpcs.sql` and
 * `20260101970060_chat_reports_moderation.sql`). The app types are in
 * apps/member/src/domain/types/chat.ts.
 */
const id = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
const isoDateTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
const localized = z.strictObject({ en: z.string(), bg: z.string() });
const kind = z.enum(['direct', 'chapter_group', 'national_group']);

export const chatStateSchema = z.strictObject({
  noticeAcked: z.boolean(),
  unreadTotal: z.number().int().min(0),
});

export const conversationSummarySchema = z.strictObject({
  id,
  kind,
  chapterId: id.nullable(),
  chapterName: localized.nullable(),
  other: personRefSchema.nullable(),
  lastMessageAt: isoDateTime.nullable(),
  preview: z.string().max(80).nullable(),
  unread: z.number().int().min(0).max(99),
});
export const conversationListSchema = z.array(conversationSummarySchema).max(100);

export const chatMessageSchema = z.strictObject({
  id: z.number().int().positive(),
  conversationId: id,
  sender: personRefSchema.nullable(),
  body: z.string().nullable(),
  hidden: z.boolean(),
  hiddenReason: z.enum(['abuse', 'harassment', 'spam', 'personal_data', 'other']).nullable(),
  createdAt: isoDateTime,
  mine: z.boolean(),
});

export const conversationPageSchema = z.strictObject({
  conversation: conversationSummarySchema,
  messages: z.array(chatMessageSchema).max(100),
  hasMore: z.boolean(),
  canReport: z.boolean(),
  canModerate: z.boolean(),
  mutedUntil: isoDateTime.nullable(),
  blockedByMe: z.boolean(),
  reportedByMe: z.boolean(),
});

export const blockListSchema = z.array(personRefSchema);

export const groupMembersSchema = z.array(
  z.strictObject({
    person: personRefSchema,
    role: z.enum(['member', 'advisor', 'chairman']),
    mutedUntil: isoDateTime.nullable(),
  }),
);

export const muteResultSchema = z.strictObject({ userId: id, mutedUntil: isoDateTime.nullable() });

export const messageReportSchema = z.strictObject({
  id,
  conversationId: id,
  kind,
  chapterId: id.nullable(),
  chapterName: localized.nullable(),
  messageId: z.number().int().positive().nullable(),
  reason: z.enum(['abuse', 'harassment', 'inappropriate_adult', 'spam', 'personal_data', 'other']),
  note: z.string().max(500).nullable(),
  status: z.enum(['open', 'closed']),
  createdAt: isoDateTime,
  closedAt: isoDateTime.nullable(),
  outcome: z.enum(['no_action', 'warned', 'member_suspended', 'referred']).nullable(),
  outcomeNote: z.string().max(500).nullable(),
});
export const reportListSchema = z.array(messageReportSchema).max(100);

export const reportedConversationSchema = z.strictObject({
  report: messageReportSchema,
  participants: z.array(personRefSchema),
  messages: z.array(chatMessageSchema).max(200),
  hasMore: z.boolean(),
});
