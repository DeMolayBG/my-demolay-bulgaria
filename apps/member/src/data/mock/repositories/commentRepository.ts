import { chapterRoleChapterIds } from '@/auth/subject';
import { announcementTarget, can, canViewAnnouncement } from '@/auth/policy';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@/data/errors';
import type { CommentRepository } from '@/data/repositories';
import { appendAudit, db, mockCall, requireSubject, type CommentRow } from '@/data/store';
import {
  COMMENT_PAGE_SIZE,
  HIDE_REASONS,
  type Announcement,
  type Comment,
  type CommentSubjectType,
  type ID,
  type Subject,
} from '@/domain';
import { DB_LIMITS } from '@/domain/limits';
import { isOrganisationWideAudience } from '@/domain/rules/announcements';
import { clock } from '@/lib/clock';
import { createId } from '@/lib/ids';
import { paths } from '@/lib/routes';

import { msg, personRef } from '../helpers';
import { notifyUsers } from '../services/notify';
import { activeUserSubjects } from '../services/subjects';

/**
 * Comments, emulating `add_comment`, `list_comments`, `comment_counts`, `delete_comment`,
 * `hide_comment` and `unhide_comment` (20260101970120): same read rule, moderators, caps, tombstones
 * and error keys. Hide and show-again are audited with ids and the reason only, never the text.
 */
// eslint-disable-next-line no-control-regex -- the SQL rejects the same control characters
const CONTROL = /[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const PER_10_MINUTES = 10;
const PER_DAY = 100;
const COUNTS_MAX = 50;

function caller(): Subject {
  const subject = requireSubject();
  if (subject.accountStatus !== 'active') throw new ForbiddenError('account_inactive');
  return subject;
}

const notReadable = () =>
  new ForbiddenError('permission_denied', undefined, 'commentsDb.errors.notReadable');
const forbidden = () =>
  new ForbiddenError('permission_denied', undefined, 'commentsDb.errors.forbidden');

/** As internal.comment_post: unknown and unreadable answer alike; only a published post. */
function readablePost(subject: Subject, subjectType: CommentSubjectType, id: ID): Announcement {
  if (subjectType !== 'post') throw notReadable();
  const post = db.get('announcements', id);
  if (!post || !canViewAnnouncement(subject, post)) throw notReadable();
  if (post.status !== 'published') {
    throw new ForbiddenError('permission_denied', undefined, 'commentsDb.errors.postNotPublished');
  }
  return post;
}

/** As internal.post_reviewers: approvers in scope, chapter-level first for a chapter post. */
function reviewers(post: Announcement): ID[] {
  const target = announcementTarget(post);
  const approvers = activeUserSubjects().filter(
    (u) => can(u.subject, 'post.approve', target) && can(u.subject, 'post.publish', target),
  );
  if (!isOrganisationWideAudience(post.audience)) {
    const local = approvers.filter((u) =>
      chapterRoleChapterIds(u.subject).some((c) => post.audience.chapterIds.includes(c)),
    );
    if (local.length > 0) return local.map((u) => u.userId);
  }
  return approvers.map((u) => u.userId);
}

function moderates(subject: Subject, post: Announcement): boolean {
  return can(subject, 'system.manage') || reviewers(post).includes(subject.userId);
}

/** As internal.comment_json. */
export function toComment(row: CommentRow, viewer: ID, moderator: boolean): Comment {
  const deleted = row.deletedAt !== null;
  const masked = row.hiddenAt !== null && !moderator && row.authorId !== viewer;
  return {
    id: row.id,
    author: deleted || masked || row.authorId === null ? null : personRef(row.authorId),
    body: deleted || masked ? null : row.body,
    hidden: row.hiddenAt !== null && !deleted,
    hiddenReason: moderator && !deleted ? row.hiddenReason : null,
    deleted,
    createdAt: row.createdAt,
    mine: row.authorId === viewer,
  };
}

const byTime = (a: CommentRow, b: CommentRow) =>
  a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);

function commentFor(subject: Subject, id: ID): { row: CommentRow; post: Announcement } {
  const row = db.get('comments', id);
  if (!row) throw new NotFoundError('comment', id);
  return { row, post: readablePost(subject, 'post', row.postId) };
}

function auditComment(
  subject: Subject,
  action: AuditActionCode,
  row: CommentRow,
  post: Announcement,
  metadata: Record<string, string>,
): void {
  appendAudit(subject, {
    action,
    entityType: 'comment',
    entityId: row.id,
    chapterId: post.chapterId,
    summary: msg(
      action === 'comment.hidden'
        ? 'messages.audit.commentHidden'
        : 'messages.audit.commentUnhidden',
    ),
    metadata: { postId: post.id, ...metadata },
  });
}
type AuditActionCode = 'comment.hidden' | 'comment.unhidden';

export function createMockCommentRepository(): CommentRepository {
  return {
    list: (subjectType, subjectId, before) =>
      mockCall(() => {
        const subject = caller();
        const post = readablePost(subject, subjectType, subjectId);
        const moderator = moderates(subject, post);
        const older = db
          .find('comments', (c) => c.postId === post.id && (!before || c.createdAt < before))
          .sort(byTime);
        const page = older.slice(-COMMENT_PAGE_SIZE);
        return {
          items: page.map((row) => toComment(row, subject.userId, moderator)),
          hasMore: older.length > page.length,
          canHide: moderator,
          canComment: can(subject, 'comment.create'),
        };
      }),

    counts: (subjectType, ids) =>
      mockCall(() => {
        const subject = caller();
        if (ids.length > COUNTS_MAX) {
          throw new ValidationError(
            { ids: 'commentsDb.errors.invalidInput' },
            'commentsDb.errors.invalidInput',
          );
        }
        if (subjectType !== 'post') return {};
        const result: Record<ID, number> = {};
        for (const id of ids) {
          const post = db.get('announcements', id);
          if (!post || post.status !== 'published' || !canViewAnnouncement(subject, post)) continue;
          result[id] = db.count(
            'comments',
            (c) => c.postId === id && c.hiddenAt === null && c.deletedAt === null,
          );
        }
        return result;
      }),

    add: (subjectType, subjectId, body) =>
      mockCall(() => {
        const subject = caller();
        if (!can(subject, 'comment.create')) throw forbidden();
        const post = readablePost(subject, subjectType, subjectId);
        const text = body.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '');
        if (text.length < 1 || text.length > DB_LIMITS.COMMENT_MAX_CHARS || CONTROL.test(text)) {
          throw new ValidationError(
            { body: 'commentsDb.errors.invalidBody' },
            'commentsDb.errors.invalidBody',
          );
        }
        const now = clock.now().getTime();
        const mine = db.find('comments', (c) => c.authorId === subject.userId);
        const since = (ms: number) => mine.filter((c) => Date.parse(c.createdAt) > now - ms).length;
        if (since(10 * 60_000) >= PER_10_MINUTES || since(24 * 3600_000) >= PER_DAY) {
          throw new ConflictError('commentsDb.errors.rateLimited');
        }
        const row: CommentRow = {
          id: createId('cmt'),
          postId: post.id,
          authorId: subject.userId,
          body: text,
          createdAt: clock.nowIso(),
          deletedAt: null,
          hiddenAt: null,
          hiddenBy: null,
          hiddenReason: null,
        };
        db.transaction(() => {
          db.upsert('comments', row);
          const link = paths.newsDetail(post.id);
          const unread = db.count(
            'notifications',
            (n) =>
              n.userId === post.authorId &&
              n.readAt === null &&
              n.link?.to === link &&
              n.title.kind === 'key' &&
              n.title.key === 'commentsDb.notifications.newComment.title',
          );
          if (unread === 0) {
            notifyUsers([post.authorId], {
              category: 'chat',
              title: msg('commentsDb.notifications.newComment.title'),
              body: msg('commentsDb.notifications.newComment.body'),
              link: { to: link, entityType: 'announcement', entityId: post.id },
              actorId: subject.userId,
            });
          }
        });
        return toComment(row, subject.userId, moderates(subject, post));
      }),

    remove: (id) =>
      mockCall(() => {
        const subject = caller();
        const { row, post } = commentFor(subject, id);
        if (row.authorId !== subject.userId) throw forbidden();
        const next = row.deletedAt === null ? { ...row, deletedAt: clock.nowIso(), body: '' } : row;
        db.upsert('comments', next);
        return toComment(next, subject.userId, moderates(subject, post));
      }),

    hide: (id, reason) =>
      mockCall(() => {
        const subject = caller();
        const { row, post } = commentFor(subject, id);
        if (!moderates(subject, post)) throw forbidden();
        if (!HIDE_REASONS.includes(reason)) {
          throw new ValidationError(
            { reason: 'commentsDb.errors.invalidInput' },
            'commentsDb.errors.invalidInput',
          );
        }
        if (row.hiddenAt !== null || row.deletedAt !== null) {
          return toComment(row, subject.userId, true);
        }
        const next: CommentRow = {
          ...row,
          hiddenAt: clock.nowIso(),
          hiddenBy: subject.userId,
          hiddenReason: reason,
        };
        db.transaction(() => {
          db.upsert('comments', next);
          auditComment(subject, 'comment.hidden', next, post, { reason });
          if (next.authorId) {
            notifyUsers([next.authorId], {
              category: 'chat',
              title: msg('commentsDb.notifications.commentHidden.title'),
              body: msg('commentsDb.notifications.commentHidden.body'),
              link: {
                to: paths.newsDetail(post.id),
                entityType: 'announcement',
                entityId: post.id,
              },
              actorId: subject.userId,
            });
          }
        });
        return toComment(next, subject.userId, true);
      }),

    unhide: (id) =>
      mockCall(() => {
        const subject = caller();
        const { row, post } = commentFor(subject, id);
        if (!moderates(subject, post)) throw forbidden();
        if (row.hiddenAt === null) return toComment(row, subject.userId, true);
        const next: CommentRow = { ...row, hiddenAt: null, hiddenBy: null, hiddenReason: null };
        db.transaction(() => {
          db.upsert('comments', next);
          auditComment(subject, 'comment.unhidden', next, post, {});
        });
        return toComment(next, subject.userId, true);
      }),
  };
}
