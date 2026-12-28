import { can } from '@/auth/policy';
import { ROLE_DEFINITIONS } from '@/auth/roles';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@/data/errors';
import type { ChatRepository } from '@/data/repositories';
import {
  appendAudit,
  db,
  mockCall,
  requireSubject,
  type ChatMessageRow,
  type ConversationRow,
  type MessageReportRow,
} from '@/data/store';
import { DB_LIMITS } from '@/domain/limits';
import {
  HIDE_REASONS,
  MUTE_REASONS,
  REPORT_OUTCOMES,
  REPORT_REASONS,
  type AuditAction,
  type ChatMessage,
  type ChatState,
  type ConversationSummary,
  type ID,
  type MessageReport,
  type PersonRef,
  type PolicyTarget,
  type Subject,
} from '@/domain';
import { clock } from '@/lib/clock';
import { createId } from '@/lib/ids';
import { paths } from '@/lib/routes';

import { chapterName, msg, personRef } from '../helpers';
import { notifyUsers } from '../services/notify';
import { activeUsersWhere, subjectForUser } from '../services/subjects';

/**
 * Chat — the mock of the chat functions (supabase/migrations/20260101970050 and 970060). Same
 * rules, same order, same error keys:
 *   identity and chat.use → the conversation (NotFoundError unless the caller may read it) →
 *   validation → permission → state → write → audit (reports and moderation only) → notify.
 * A message is not an administrative act: sending writes no audit entry. Notifications carry no
 * body, no sender name and no chapter.
 */

const MEMBER_TYPES = ['active', 'senior', 'advisor'] as const;
// eslint-disable-next-line no-control-regex -- the SQL rejects the same control characters
const CONTROL = /[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const nowIso = (): string => clock.nowIso();
const hoursAgo = (iso: string, hours: number): boolean =>
  Date.parse(iso) > clock.now().getTime() - hours * 3_600_000;

function caller(): Subject {
  const subject = requireSubject();
  if (subject.accountStatus !== 'active') throw new ForbiddenError('account_inactive');
  if (!can(subject, 'chat.use')) throw new ForbiddenError('permission_denied');
  return subject;
}

const memberOf = (userId: ID) => db.get('members', userId);
const isActive = (userId: ID): boolean => subjectForUser(userId)?.accountStatus === 'active';

function activeRoles(userId: ID) {
  const now = clock.now().getTime();
  return db.find(
    'roleAssignments',
    (ra) =>
      ra.userId === userId &&
      Date.parse(ra.assignedAt) <= now &&
      (ra.endedAt === null || Date.parse(ra.endedAt) > now),
  );
}
const officeHolder = (userId: ID): boolean => activeRoles(userId).length > 0;

function groupMember(conversation: ConversationRow, userId: ID): boolean {
  const member = memberOf(userId);
  if (!member || !isActive(userId)) return false;
  const typed = (MEMBER_TYPES as readonly string[]).includes(member.memberType);
  if (conversation.kind === 'chapter_group') {
    return (
      (typed && member.chapterId === conversation.chapterId) ||
      activeRoles(userId).some(
        (ra) =>
          ra.role === 'ch_chairman' &&
          (ra.scope.chapterIds ?? []).includes(conversation.chapterId!),
      )
    );
  }
  if (conversation.kind === 'national_group') {
    return (
      typed || activeRoles(userId).some((ra) => ROLE_DEFINITIONS[ra.role].level === 'national')
    );
  }
  return false;
}

function moderationTarget(conversation: ConversationRow): PolicyTarget {
  return conversation.kind === 'chapter_group'
    ? { chapterId: conversation.chapterId }
    : { chapterId: null, level: 'national' };
}

function canModerate(subject: Subject | null, conversation: ConversationRow): boolean {
  if (!subject || conversation.kind === 'direct') return false;
  return can(subject, 'chat.moderate', moderationTarget(conversation));
}

const participantId = (conversationId: ID, userId: ID): ID => `${conversationId}:${userId}`;
const isParticipant = (conversationId: ID, userId: ID): boolean =>
  db.get('conversationParticipants', participantId(conversationId, userId)) !== undefined;

function canRead(subject: Subject, conversation: ConversationRow): boolean {
  if (conversation.kind === 'direct') return isParticipant(conversation.id, subject.userId);
  return groupMember(conversation, subject.userId) || canModerate(subject, conversation);
}

function readable(subject: Subject, conversationId: ID): ConversationRow {
  const conversation = db.get('conversations', conversationId);
  if (!conversation || !canRead(subject, conversation)) {
    throw new NotFoundError('conversation', conversationId);
  }
  return conversation;
}

const noticeAcked = (userId: ID): boolean => !!db.get('chatUsers', userId)?.noticeAckAt;

function messagesOf(conversationId: ID): ChatMessageRow[] {
  return db
    .find('chatMessages', (m) => m.conversationId === conversationId)
    .sort((a, b) => b.seq - a.seq);
}

function nextSeq(): number {
  return db.list('chatMessages').reduce((max, m) => Math.max(max, m.seq), 0) + 1;
}

function toMessage(row: ChatMessageRow, viewer: ID | null, moderator: boolean): ChatMessage {
  const masked = row.hiddenAt !== null && !moderator && row.senderId !== viewer;
  return {
    id: row.seq,
    conversationId: row.conversationId,
    sender: masked || row.senderId === null ? null : personRef(row.senderId),
    body: masked ? null : row.body,
    hidden: row.hiddenAt !== null,
    hiddenReason: moderator ? row.hiddenReason : null,
    createdAt: row.createdAt,
    mine: viewer !== null && row.senderId === viewer,
  };
}

function toSummary(conversation: ConversationRow, viewer: ID): ConversationSummary {
  const messages = messagesOf(conversation.id);
  const pointer =
    db.get('conversationParticipants', participantId(conversation.id, viewer))?.lastReadMessageId ??
    0;
  const otherId =
    conversation.kind === 'direct'
      ? db
          .find(
            'conversationParticipants',
            (p) => p.conversationId === conversation.id && p.userId !== viewer,
          )
          .map((p) => p.userId)[0]
      : undefined;
  const lastVisible = messages.find((m) => m.hiddenAt === null);
  return {
    id: conversation.id,
    kind: conversation.kind,
    chapterId: conversation.chapterId,
    chapterName: conversation.chapterId ? chapterName(conversation.chapterId) : null,
    other: otherId && memberOf(otherId) ? personRef(otherId) : null,
    lastMessageAt: conversation.lastMessageAt,
    preview: lastVisible ? lastVisible.body.slice(0, 80) : null,
    unread: Math.min(
      99,
      messages.filter((m) => m.hiddenAt === null && m.senderId !== viewer && m.seq > pointer)
        .length,
    ),
  };
}

function conversationsFor(subject: Subject): ConversationRow[] {
  return db
    .list('conversations')
    .filter((c) =>
      c.kind === 'direct'
        ? isParticipant(c.id, subject.userId)
        : groupMember(c, subject.userId) || canModerate(subject, c),
    );
}

function setPointer(conversationId: ID, userId: ID, upTo: number): void {
  const id = participantId(conversationId, userId);
  const row = db.get('conversationParticipants', id);
  db.upsert('conversationParticipants', {
    id,
    conversationId,
    userId,
    lastReadMessageId: Math.max(row?.lastReadMessageId ?? 0, upTo),
  });
}

/** The rule table of M2h.1 (start_direct). */
export function mayStart(callerId: ID, targetId: ID): boolean {
  const c = memberOf(callerId);
  const t = memberOf(targetId);
  if (!c || !t || callerId === targetId || !isActive(callerId) || !isActive(targetId)) return false;
  if (db.get('userBlocks', `${targetId}:${callerId}`)) return false;
  if (c.memberType === 'parent') {
    const children = subjectForUser(callerId)?.linkedMemberIds ?? [];
    return (
      t.memberType === 'advisor' && children.some((id) => memberOf(id)?.chapterId === t.chapterId)
    );
  }
  if (!(MEMBER_TYPES as readonly string[]).includes(t.memberType)) return false;
  return (
    c.chapterId === t.chapterId ||
    t.memberType === 'advisor' ||
    officeHolder(targetId) ||
    c.memberType === 'advisor' ||
    officeHolder(callerId)
  );
}

function stateOf(subject: Subject): ChatState {
  return {
    noticeAcked: noticeAcked(subject.userId),
    unreadTotal: conversationsFor(subject).reduce(
      (n, c) => n + toSummary(c, subject.userId).unread,
      0,
    ),
  };
}

const reviewer = (subject: Subject): boolean =>
  can(subject, 'chat.report.review', { chapterId: null, level: 'national' });

function toReport(row: MessageReportRow): MessageReport {
  const conversation = db.get('conversations', row.conversationId)!;
  return {
    id: row.id,
    conversationId: row.conversationId,
    kind: conversation.kind,
    chapterId: conversation.chapterId,
    chapterName: conversation.chapterId ? chapterName(conversation.chapterId) : null,
    messageId: row.messageId,
    reason: row.reason,
    note: row.note,
    status: row.status,
    createdAt: row.createdAt,
    closedAt: row.closedAt,
    outcome: row.outcome,
    outcomeNote: row.outcomeNote,
  };
}

function audit(
  subject: Subject,
  action: AuditAction,
  entityType: 'conversation' | 'message_report',
  entityId: ID,
  chapterId: ID | null,
  summaryKey: string,
  metadata: Record<string, string | number>,
): void {
  appendAudit(subject, {
    action,
    entityType,
    entityId,
    chapterId,
    summary: msg(`messages.audit.${summaryKey}`),
    metadata,
  });
}

function moderatedMessage(subject: Subject, messageId: number): ChatMessageRow {
  const row = db.get('chatMessages', String(messageId));
  if (!row) throw new NotFoundError('message', String(messageId));
  const conversation = readable(subject, row.conversationId);
  if (conversation.kind === 'direct') {
    throw new ForbiddenError('permission_denied', undefined, 'chatDb.errors.directNotModerated');
  }
  if (!canModerate(subject, conversation)) {
    throw new ForbiddenError('permission_denied', undefined, 'chatDb.errors.forbidden');
  }
  return row;
}

function moderatedGroup(subject: Subject, conversationId: ID): ConversationRow {
  const conversation = readable(subject, conversationId);
  if (conversation.kind === 'direct') {
    throw new ForbiddenError('permission_denied', undefined, 'chatDb.errors.directNotModerated');
  }
  if (!canModerate(subject, conversation)) {
    throw new ForbiddenError('permission_denied', undefined, 'chatDb.errors.forbidden');
  }
  return conversation;
}

function activeMute(conversationId: ID, userId: ID) {
  const mute = db.get('groupMutes', participantId(conversationId, userId));
  return mute && mute.liftedAt === null && Date.parse(mute.mutedUntil) > clock.now().getTime()
    ? mute
    : null;
}

function notify(
  recipients: ID[],
  kind: 'reportOpened' | 'reportClosed' | 'messageHidden',
  actorId: ID | null,
  reportId: ID | null,
): void {
  notifyUsers(recipients, {
    category: kind === 'reportOpened' ? 'approvals' : 'chat',
    title: msg(`chatDb.notifications.${kind}.title`),
    body: msg(`chatDb.notifications.${kind}.body`),
    link: reportId
      ? {
          to: paths.adminReports({ report: reportId }),
          entityType: 'message_report',
          entityId: reportId,
        }
      : null,
    actorId,
  });
}

export function createMockChatRepository(): ChatRepository {
  return {
    state: () => mockCall(() => stateOf(caller())),

    ackNotice: () =>
      mockCall(() => {
        const subject = caller();
        if (!noticeAcked(subject.userId)) {
          db.upsert('chatUsers', { id: subject.userId, noticeAckAt: nowIso() });
        }
        return stateOf(subject);
      }),

    list: () =>
      mockCall(() => {
        const subject = caller();
        return conversationsFor(subject)
          .sort(
            (a, b) =>
              (b.lastMessageAt ?? '').localeCompare(a.lastMessageAt ?? '') ||
              a.kind.localeCompare(b.kind) ||
              b.createdAt.localeCompare(a.createdAt) ||
              a.id.localeCompare(b.id),
          )
          .slice(0, 100)
          .map((c) => toSummary(c, subject.userId));
      }),

    get: (conversationId, before) =>
      mockCall(() => {
        const subject = caller();
        const conversation = readable(subject, conversationId);
        const moderator = canModerate(subject, conversation);
        const all = messagesOf(conversation.id).filter(
          (m) => before === undefined || m.seq < before,
        );
        const page = all.slice(0, 50);
        if (before === undefined && page[0])
          setPointer(conversation.id, subject.userId, page[0].seq);
        const otherId =
          conversation.kind === 'direct'
            ? db
                .find(
                  'conversationParticipants',
                  (p) => p.conversationId === conversation.id && p.userId !== subject.userId,
                )
                .map((p) => p.userId)[0]
            : undefined;
        const mute =
          conversation.kind === 'direct' ? null : activeMute(conversation.id, subject.userId);
        return {
          conversation: toSummary(conversation, subject.userId),
          messages: page.map((m) => toMessage(m, subject.userId, moderator)),
          hasMore: all.length > page.length,
          canReport: true,
          canModerate: moderator,
          mutedUntil: mute?.mutedUntil ?? null,
          blockedByMe: !!otherId && !!db.get('userBlocks', `${subject.userId}:${otherId}`),
          reportedByMe:
            db.count(
              'messageReports',
              (r) =>
                r.conversationId === conversation.id &&
                r.reporterId === subject.userId &&
                r.status === 'open',
            ) > 0,
        };
      }),

    markRead: (conversationId, upTo) =>
      mockCall(() => {
        const subject = caller();
        readable(subject, conversationId);
        setPointer(conversationId, subject.userId, upTo);
      }),

    startDirect: (userId) =>
      mockCall(() => {
        const subject = caller();
        if (!userId || userId === subject.userId) {
          throw new ForbiddenError('permission_denied', undefined, 'chatDb.errors.cannotStart');
        }
        const key = [subject.userId, userId].sort().join(':');
        const existing = db.find('conversations', (c) => c.directKey === key)[0];
        if (existing) return toSummary(existing, subject.userId);
        if (!noticeAcked(subject.userId)) throw new ConflictError('chatDb.errors.noticeNeeded');
        if (!mayStart(subject.userId, userId)) {
          throw new ForbiddenError('permission_denied', undefined, 'chatDb.errors.cannotStart');
        }
        const today = db.count(
          'conversations',
          (c) => c.kind === 'direct' && c.createdBy === subject.userId && hoursAgo(c.createdAt, 24),
        );
        if (today >= DB_LIMITS.CHAT_NEW_DIRECT_PER_DAY) {
          throw new ConflictError('chatDb.errors.rateLimited');
        }
        const conversation: ConversationRow = {
          id: createId('conv'),
          kind: 'direct',
          chapterId: null,
          directKey: key,
          createdBy: subject.userId,
          createdAt: nowIso(),
          lastMessageAt: null,
        };
        db.transaction(() => {
          db.upsert('conversations', conversation);
          for (const id of [subject.userId, userId]) {
            db.upsert('conversationParticipants', {
              id: participantId(conversation.id, id),
              conversationId: conversation.id,
              userId: id,
              lastReadMessageId: null,
            });
          }
        });
        return toSummary(conversation, subject.userId);
      }),

    send: (conversationId, body) =>
      mockCall(() => {
        const subject = caller();
        const conversation = readable(subject, conversationId);
        if (!noticeAcked(subject.userId)) throw new ConflictError('chatDb.errors.noticeNeeded');
        const text = body.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '');
        if (text.length < 1 || text.length > DB_LIMITS.MESSAGE_MAX_CHARS || CONTROL.test(text)) {
          throw new ValidationError(
            { body: 'chatDb.errors.invalidBody' },
            'chatDb.errors.invalidBody',
          );
        }
        if (conversation.kind === 'direct') {
          const otherId = db
            .find(
              'conversationParticipants',
              (p) => p.conversationId === conversation.id && p.userId !== subject.userId,
            )
            .map((p) => p.userId)[0];
          if (
            !otherId ||
            !isActive(otherId) ||
            db.get('userBlocks', `${subject.userId}:${otherId}`) ||
            db.get('userBlocks', `${otherId}:${subject.userId}`)
          ) {
            throw new ForbiddenError('permission_denied', undefined, 'chatDb.errors.cannotSend');
          }
        } else {
          if (!groupMember(conversation, subject.userId) && !canModerate(subject, conversation)) {
            throw new ForbiddenError('permission_denied', undefined, 'chatDb.errors.cannotSend');
          }
          if (activeMute(conversation.id, subject.userId)) {
            throw new ForbiddenError('permission_denied', undefined, 'chatDb.errors.muted');
          }
        }
        const mine = db.find('chatMessages', (m) => m.senderId === subject.userId);
        if (
          mine.filter((m) => hoursAgo(m.createdAt, 1 / 60)).length >= 30 ||
          mine.filter((m) => hoursAgo(m.createdAt, 24)).length >= 600
        ) {
          throw new ConflictError('chatDb.errors.rateLimited');
        }
        const seq = nextSeq();
        const row: ChatMessageRow = {
          id: String(seq),
          seq,
          conversationId: conversation.id,
          senderId: subject.userId,
          body: text,
          createdAt: nowIso(),
          hiddenAt: null,
          hiddenBy: null,
          hiddenReason: null,
        };
        db.transaction(() => {
          db.upsert('chatMessages', row);
          db.upsert('conversations', { ...conversation, lastMessageAt: row.createdAt });
          setPointer(conversation.id, subject.userId, seq);
          if (conversation.kind === 'direct') {
            const otherId = db
              .find(
                'conversationParticipants',
                (p) => p.conversationId === conversation.id && p.userId !== subject.userId,
              )
              .map((p) => p.userId)[0]!;
            const link = paths.messages({ c: conversation.id });
            const unread = db.count(
              'notifications',
              (n) => n.userId === otherId && n.readAt === null && n.link?.to === link,
            );
            if (unread === 0) {
              notifyUsers([otherId], {
                category: 'chat',
                title: msg('chatDb.notifications.newMessage.title'),
                body: msg('chatDb.notifications.newMessage.body'),
                link: { to: link, entityType: 'conversation', entityId: conversation.id },
                actorId: null,
              });
            }
          }
        });
        return toMessage(row, subject.userId, canModerate(subject, conversation));
      }),

    searchPeople: (query) =>
      mockCall(() => {
        const subject = caller();
        const q = query.trim().toLocaleLowerCase();
        if (q.length < 2 || q.length > 80) return [];
        return db
          .list('members')
          .filter(
            (m) =>
              m.userId !== subject.userId &&
              (m.displayName.en.toLocaleLowerCase().includes(q) ||
                m.displayName.bg.toLocaleLowerCase().includes(q)) &&
              mayStart(subject.userId, m.userId),
          )
          .sort((a, b) => a.displayName.bg.localeCompare(b.displayName.bg, 'bg'))
          .slice(0, 20)
          .map((m): PersonRef => personRef(m.userId));
      }),

    block: (userId) =>
      mockCall(() => {
        const subject = caller();
        if (!userId || userId === subject.userId || !memberOf(userId)) {
          throw new ValidationError(
            { user: 'chatDb.errors.invalidInput' },
            'chatDb.errors.invalidInput',
          );
        }
        const id = `${subject.userId}:${userId}`;
        if (!db.get('userBlocks', id)) {
          db.upsert('userBlocks', {
            id,
            blockerId: subject.userId,
            blockedId: userId,
            createdAt: nowIso(),
          });
        }
      }),

    unblock: (userId) =>
      mockCall(() => {
        const subject = caller();
        db.remove('userBlocks', `${subject.userId}:${userId}`);
      }),

    blocks: () =>
      mockCall(() => {
        const subject = caller();
        return db
          .find('userBlocks', (b) => b.blockerId === subject.userId)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map((b) => personRef(b.blockedId));
      }),

    report: (conversationId, reason, note, messageId) =>
      mockCall(() => {
        const subject = caller();
        const conversation = readable(subject, conversationId);
        const text = note?.trim() || null;
        if (!(REPORT_REASONS as readonly string[]).includes(reason)) {
          throw new ValidationError(
            { reason: 'chatDb.errors.invalidInput' },
            'chatDb.errors.invalidInput',
          );
        }
        if (text && text.length > 500) {
          throw new ValidationError(
            { note: 'chatDb.errors.invalidInput' },
            'chatDb.errors.invalidInput',
          );
        }
        if (
          messageId !== undefined &&
          db.get('chatMessages', String(messageId))?.conversationId !== conversation.id
        ) {
          throw new ValidationError(
            { message: 'chatDb.errors.invalidInput' },
            'chatDb.errors.invalidInput',
          );
        }
        const open = db.count(
          'messageReports',
          (r) => r.reporterId === subject.userId && r.status === 'open',
        );
        if (open >= 3) throw new ConflictError('chatDb.errors.tooManyReports');
        const row: MessageReportRow = {
          id: createId('rep'),
          conversationId: conversation.id,
          messageId: messageId ?? null,
          reporterId: subject.userId,
          reason,
          note: text,
          status: 'open',
          createdAt: nowIso(),
          closedBy: null,
          closedAt: null,
          outcome: null,
          outcomeNote: null,
        };
        db.transaction(() => {
          db.upsert('messageReports', row);
          audit(
            subject,
            'chat.conversation_reported',
            'conversation',
            conversation.id,
            conversation.chapterId,
            'chatConversationReported',
            { reportId: row.id, reason, kind: conversation.kind },
          );
          const admins = activeUsersWhere(reviewer);
          notify(admins, 'reportOpened', subject.userId, row.id);
          if (conversation.kind === 'chapter_group') {
            const moderators = activeUsersWhere(
              (s) => canModerate(s, conversation) && !admins.includes(s.userId),
            );
            notify(moderators, 'reportOpened', subject.userId, null);
          }
        });
        return toReport(row);
      }),

    groupMembers: (conversationId) =>
      mockCall(() => {
        const subject = caller();
        const conversation = readable(subject, conversationId);
        if (conversation.kind === 'direct') throw new NotFoundError('conversation', conversationId);
        const moderator = canModerate(subject, conversation);
        return db
          .list('members')
          .filter((m) => groupMember(conversation, m.userId))
          .sort((a, b) => a.displayName.bg.localeCompare(b.displayName.bg, 'bg'))
          .slice(0, 500)
          .map((m) => {
            const chairman = activeRoles(m.userId).some(
              (ra) =>
                ra.role === 'ch_chairman' &&
                (conversation.chapterId === null ||
                  (ra.scope.chapterIds ?? []).includes(conversation.chapterId)),
            );
            return {
              person: personRef(m.userId),
              role: chairman ? 'chairman' : m.memberType === 'advisor' ? 'advisor' : 'member',
              mutedUntil: moderator
                ? (activeMute(conversation.id, m.userId)?.mutedUntil ?? null)
                : null,
            } as const;
          });
      }),

    hide: (messageId, reason) =>
      mockCall(() => {
        const subject = caller();
        const row = moderatedMessage(subject, messageId);
        if (!(HIDE_REASONS as readonly string[]).includes(reason)) {
          throw new ValidationError(
            { reason: 'chatDb.errors.invalidInput' },
            'chatDb.errors.invalidInput',
          );
        }
        if (row.hiddenAt !== null) return toMessage(row, subject.userId, true);
        const conversation = db.get('conversations', row.conversationId)!;
        const next = { ...row, hiddenAt: nowIso(), hiddenBy: subject.userId, hiddenReason: reason };
        db.transaction(() => {
          db.upsert('chatMessages', next);
          audit(
            subject,
            'chat.message_hidden',
            'conversation',
            conversation.id,
            conversation.chapterId,
            'chatMessageHidden',
            { messageId, reason },
          );
          if (row.senderId) notify([row.senderId], 'messageHidden', subject.userId, null);
        });
        return toMessage(next, subject.userId, true);
      }),

    unhide: (messageId) =>
      mockCall(() => {
        const subject = caller();
        const row = moderatedMessage(subject, messageId);
        if (row.hiddenAt === null) return toMessage(row, subject.userId, true);
        const conversation = db.get('conversations', row.conversationId)!;
        const next = { ...row, hiddenAt: null, hiddenBy: null, hiddenReason: null };
        db.transaction(() => {
          db.upsert('chatMessages', next);
          audit(
            subject,
            'chat.message_unhidden',
            'conversation',
            conversation.id,
            conversation.chapterId,
            'chatMessageUnhidden',
            { messageId },
          );
        });
        return toMessage(next, subject.userId, true);
      }),

    mute: (conversationId, userId, hours, reason) =>
      mockCall(() => {
        const subject = caller();
        const conversation = moderatedGroup(subject, conversationId);
        if (!Number.isInteger(hours) || hours < 1 || hours > 720) {
          throw new ValidationError(
            { hours: 'chatDb.errors.invalidInput' },
            'chatDb.errors.invalidInput',
          );
        }
        if (!(MUTE_REASONS as readonly string[]).includes(reason)) {
          throw new ValidationError(
            { reason: 'chatDb.errors.invalidInput' },
            'chatDb.errors.invalidInput',
          );
        }
        const target = subjectForUser(userId);
        if (
          userId === subject.userId ||
          !groupMember(conversation, userId) ||
          (target && reviewer(target))
        ) {
          throw new ForbiddenError('permission_denied', undefined, 'chatDb.errors.forbidden');
        }
        const mutedUntil = new Date(clock.now().getTime() + hours * 3_600_000).toISOString();
        db.transaction(() => {
          db.upsert('groupMutes', {
            id: participantId(conversation.id, userId),
            conversationId: conversation.id,
            userId,
            mutedBy: subject.userId,
            reason,
            mutedUntil,
            liftedAt: null,
          });
          audit(
            subject,
            'chat.member_muted',
            'conversation',
            conversation.id,
            conversation.chapterId,
            'chatMemberMuted',
            { hours, reason },
          );
          notifyUsers([userId], {
            category: 'chat',
            title: msg('chatDb.notifications.muted.title'),
            body: msg('chatDb.notifications.muted.body', { until: mutedUntil }),
            link: null,
            actorId: subject.userId,
          });
        });
        return { userId, mutedUntil };
      }),

    unmute: (conversationId, userId) =>
      mockCall(() => {
        const subject = caller();
        const conversation = moderatedGroup(subject, conversationId);
        const mute = activeMute(conversation.id, userId);
        if (!mute) return { userId, mutedUntil: null };
        db.transaction(() => {
          db.upsert('groupMutes', { ...mute, liftedAt: nowIso() });
          audit(
            subject,
            'chat.member_unmuted',
            'conversation',
            conversation.id,
            conversation.chapterId,
            'chatMemberUnmuted',
            {},
          );
        });
        return { userId, mutedUntil: null };
      }),

    reports: (status) =>
      mockCall(() => {
        const subject = caller();
        if (!reviewer(subject))
          throw new ForbiddenError('permission_denied', undefined, 'chatDb.errors.forbidden');
        return db
          .find('messageReports', (r) => status === 'all' || r.status === status)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id))
          .slice(0, 100)
          .map(toReport);
      }),

    readReported: (reportId, before) =>
      mockCall(() => {
        const subject = caller();
        if (!reviewer(subject))
          throw new ForbiddenError('permission_denied', undefined, 'chatDb.errors.forbidden');
        const row = db.get('messageReports', reportId);
        if (!row) throw new NotFoundError('message_report', reportId);
        if (row.status === 'closed' && row.closedAt && !hoursAgo(row.closedAt, 30 * 24)) {
          throw new ForbiddenError(
            'permission_denied',
            undefined,
            'chatDb.errors.reportClosedTooLong',
          );
        }
        const conversation = db.get('conversations', row.conversationId)!;
        const all = messagesOf(conversation.id).filter(
          (m) => before === undefined || m.seq < before,
        );
        const page = all.slice(0, 100);
        audit(
          subject,
          'chat.report_read',
          'message_report',
          row.id,
          conversation.chapterId,
          'chatReportRead',
          { reportId: row.id, count: page.length },
        );
        return {
          report: toReport(row),
          participants:
            conversation.kind === 'direct'
              ? db
                  .find('conversationParticipants', (p) => p.conversationId === conversation.id)
                  .map((p) => personRef(p.userId))
              : [],
          messages: page.map((m) => toMessage(m, subject.userId, true)),
          hasMore: all.length > page.length,
        };
      }),

    closeReport: (reportId, outcome, note) =>
      mockCall(() => {
        const subject = caller();
        if (!reviewer(subject))
          throw new ForbiddenError('permission_denied', undefined, 'chatDb.errors.forbidden');
        const row = db.get('messageReports', reportId);
        if (!row) throw new NotFoundError('message_report', reportId);
        const text = note?.trim() || null;
        if (!(REPORT_OUTCOMES as readonly string[]).includes(outcome)) {
          throw new ValidationError(
            { outcome: 'chatDb.errors.invalidInput' },
            'chatDb.errors.invalidInput',
          );
        }
        if (text && text.length > 500) {
          throw new ValidationError(
            { note: 'chatDb.errors.invalidInput' },
            'chatDb.errors.invalidInput',
          );
        }
        if (row.status !== 'open') throw new ConflictError('chatDb.errors.reportNotOpen');
        const conversation = db.get('conversations', row.conversationId)!;
        const next: MessageReportRow = {
          ...row,
          status: 'closed',
          closedBy: subject.userId,
          closedAt: nowIso(),
          outcome,
          outcomeNote: text,
        };
        db.transaction(() => {
          db.upsert('messageReports', next);
          audit(
            subject,
            'chat.report_closed',
            'message_report',
            row.id,
            conversation.chapterId,
            'chatReportClosed',
            { reportId: row.id, outcome },
          );
          if (row.reporterId) notify([row.reporterId], 'reportClosed', subject.userId, null);
        });
        return toReport(next);
      }),
  };
}
