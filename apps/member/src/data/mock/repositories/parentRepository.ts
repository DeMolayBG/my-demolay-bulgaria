import { can } from '@/auth/policy';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@/data/errors';
import type { ParentRepository } from '@/data/repositories';
import { appendAudit, db, mockCall, requireSubject } from '@/data/store';
import type { ParentPostRow } from '@/data/store/schema';
import {
  PARENT_POST_KINDS,
  PARENT_POST_LIMITS,
  PUSH_SWITCH_CATEGORIES,
  type AuditAction,
  type MinorPushControl,
  type ParentPost,
  type ParentPostInput,
  type Subject,
} from '@/domain';
import { clock } from '@/lib/clock';
import { createId } from '@/lib/ids';
import { paths } from '@/lib/routes';

import { msg } from '../helpers';
import { memberIsMinor } from '../services/minorPush';
import { notifyUsers } from '../services/notify';
import { activeUserSubjects } from '../services/subjects';

/**
 * The parents' feed (M2g.9), the mock twin of `20260101960220_parents_rpcs.sql`: the same checks in
 * the same order, the same error keys, one audit entry per action, and the same notifications (the
 * moderators' carries the kind only; the author's never carries the rejection reason).
 */

const KIND_LABELS: Record<ParentPostRow['kind'], { en: string; bg: string }> = {
  idea: { en: 'idea', bg: 'идея' },
  request: { en: 'request', bg: 'молба' },
  proposal: { en: 'proposal', bg: 'предложение' },
};

function toPost(row: ParentPostRow, withReason = false): ParentPost {
  const author = db.get('members', row.authorId);
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    body: row.body,
    status: row.status,
    authorName: author?.displayName ?? { en: '', bg: '' },
    createdAt: row.createdAt,
    publishedAt: row.publishedAt,
    decidedAt: row.decidedAt,
    rejectReason: withReason ? row.rejectReason : null,
  };
}

function audit(subject: Subject, action: AuditAction, row: ParentPostRow, key: string): void {
  appendAudit(subject, {
    action,
    entityType: 'parent_post',
    entityId: row.id,
    chapterId: null,
    summary: msg(`messages.audit.${key}`),
    metadata: { kind: row.kind },
  });
}

function requireActive(subject: Subject): void {
  if (subject.accountStatus !== 'active') {
    throw new ForbiddenError('account_inactive');
  }
}

/**
 * As internal.parent_post_visible_to: a published post for an active holder of `parents.read`, any
 * own post for an active author, a pending or rejected one for a holder of `parents.moderate`.
 */
export function parentPostVisible(subject: Subject, row: ParentPostRow): boolean {
  if (subject.accountStatus !== 'active') return false;
  return (
    (row.status === 'published' && can(subject, 'parents.read')) ||
    row.authorId === subject.userId ||
    ((row.status === 'pending' || row.status === 'rejected') && can(subject, 'parents.moderate'))
  );
}

/** As internal.minor_push_parent: the caller when an active parent, else null. */
function minorPushParent(subject: Subject): string | null {
  requireActive(subject);
  const me = db.get('members', subject.userId);
  return me?.memberType === 'parent' ? subject.userId : null;
}

/** As internal.minor_push_children: linked children who are active minors. */
function minorPushChildren(parentId: string): string[] {
  const parent = db.get('members', parentId);
  return (parent?.linkedMemberIds ?? []).filter(
    (id) => db.get('users', id)?.status === 'active' && memberIsMinor(id),
  );
}

function toMinorPush(childId: string): MinorPushControl {
  const child = db.get('members', childId);
  const row = db.get('minorPushControls', childId);
  return {
    childId,
    displayName: child?.displayName ?? { en: '', bg: '' },
    allOff: row?.allOff ?? false,
    offCategories: row ? [...row.offCategories] : [],
    updatedAt: row?.updatedAt ?? null,
  };
}

function lockForReview(subject: Subject, id: string): ParentPostRow {
  if (!can(subject, 'parents.moderate')) {
    throw new ForbiddenError('permission_denied', 'parents.moderate', 'parentsDb.errors.forbidden');
  }
  const row = db.get('parentPosts', id);
  if (!row || row.status === 'withdrawn') throw new NotFoundError('parent_post', id);
  if (row.authorId === subject.userId) {
    throw new ForbiddenError('self_action', 'parents.moderate', 'parentsDb.errors.ownPost');
  }
  if (row.status !== 'pending') throw new ConflictError('parentsDb.errors.invalidState');
  return row;
}

function validate(input: ParentPostInput): { title: string; body: string } {
  const title = input.title.trim();
  const body = input.body.trim();
  const errors: Record<string, string> = {};
  if (!(PARENT_POST_KINDS as readonly string[]).includes(input.kind))
    errors.kind = 'validation.invalid';
  if (title.length < PARENT_POST_LIMITS.titleMin || title.length > PARENT_POST_LIMITS.titleMax) {
    errors.title = 'validation.invalid';
  }
  if (body.length < PARENT_POST_LIMITS.bodyMin || body.length > PARENT_POST_LIMITS.bodyMax) {
    errors.body = 'validation.invalid';
  }
  if (Object.keys(errors).length > 0) {
    throw new ValidationError(errors, 'parentsDb.errors.invalidInput');
  }
  return { title, body };
}

function notifyModerators(row: ParentPostRow): void {
  const moderators = activeUserSubjects()
    .filter((u) => u.userId !== row.authorId && can(u.subject, 'parents.moderate'))
    .map((u) => u.userId);
  notifyUsers(moderators, {
    category: 'approvals',
    title: msg('messages.notifications.parentPostPending.title'),
    body: msg('messages.notifications.parentPostPending.body', { kind: KIND_LABELS[row.kind] }),
    link: { to: paths.parents({ view: 'review' }), entityType: 'parent_post', entityId: row.id },
    actorId: row.authorId,
  });
}

function notifyAuthor(
  row: ParentPostRow,
  key: 'parentPostApproved' | 'parentPostRejected',
  actorId: string,
) {
  notifyUsers([row.authorId], {
    category: 'approvals',
    title: msg(`messages.notifications.${key}.title`),
    body: msg(`messages.notifications.${key}.body`),
    link: { to: paths.parents({ view: 'mine' }), entityType: 'parent_post', entityId: row.id },
    actorId,
  });
}

export function createMockParentRepository(): ParentRepository {
  return {
    listPosts: (before, limit = 20) =>
      mockCall(() => {
        const subject = requireSubject();
        requireActive(subject);
        if (!can(subject, 'parents.read')) {
          throw new ForbiddenError(
            'permission_denied',
            'parents.read',
            'parentsDb.errors.forbidden',
          );
        }
        const size = Math.min(Math.max(Math.trunc(limit), 1), PARENT_POST_LIMITS.pageMax);
        const rows = db
          .list('parentPosts')
          .filter((row) => row.status === 'published' && row.publishedAt !== null)
          .filter((row) => !before || (row.publishedAt ?? '') < before)
          .sort(
            (a, b) =>
              (b.publishedAt ?? '').localeCompare(a.publishedAt ?? '') || b.id.localeCompare(a.id),
          );
        const page = rows.slice(0, size);
        return {
          items: page.map((row) => toPost(row)),
          nextBefore: rows.length > size ? (page.at(-1)?.publishedAt ?? null) : null,
        };
      }),

    get: (id) =>
      mockCall(() => {
        const subject = requireSubject();
        requireActive(subject);
        const row = db.get('parentPosts', id);
        if (!row || !parentPostVisible(subject, row)) throw new NotFoundError('parent_post', id);
        return toPost(row, row.authorId === subject.userId);
      }),

    listMine: () =>
      mockCall(() => {
        const subject = requireSubject();
        requireActive(subject);
        return db
          .list('parentPosts')
          .filter((row) => row.authorId === subject.userId)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id))
          .slice(0, 100)
          .map((row) => toPost(row, true));
      }),

    listPending: () =>
      mockCall(() => {
        const subject = requireSubject();
        requireActive(subject);
        if (!can(subject, 'parents.moderate')) {
          throw new ForbiddenError(
            'permission_denied',
            'parents.moderate',
            'parentsDb.errors.forbidden',
          );
        }
        const rows = db
          .list('parentPosts')
          .filter((row) => row.status === 'pending' && row.authorId !== subject.userId)
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
        return { items: rows.slice(0, 100).map((row) => toPost(row)), total: rows.length };
      }),

    submit: (input) =>
      mockCall(() => {
        const subject = requireSubject();
        requireActive(subject);
        if (!can(subject, 'parents.post')) {
          throw new ForbiddenError(
            'permission_denied',
            'parents.post',
            'parentsDb.errors.forbidden',
          );
        }
        const { title, body } = validate(input);
        const pending = db
          .list('parentPosts')
          .filter((row) => row.authorId === subject.userId && row.status === 'pending').length;
        if (pending >= PARENT_POST_LIMITS.maxPending) {
          throw new ConflictError('parentsDb.errors.tooManyPending');
        }
        const row: ParentPostRow = {
          id: createId('pp'),
          authorId: subject.userId,
          kind: input.kind,
          title,
          body,
          status: 'pending',
          createdAt: clock.nowIso(),
          publishedAt: null,
          decidedBy: null,
          decidedAt: null,
          rejectReason: null,
        };
        db.transaction(() => {
          db.upsert('parentPosts', row);
          audit(subject, 'parent_post.submitted', row, 'parentPostSubmitted');
          notifyModerators(row);
        });
        return toPost(row, true);
      }),

    withdraw: (id) =>
      mockCall(() => {
        const subject = requireSubject();
        requireActive(subject);
        const row = db.get('parentPosts', id);
        if (!row) throw new NotFoundError('parent_post', id);
        if (row.authorId !== subject.userId) {
          if (row.status === 'published' || can(subject, 'parents.moderate')) {
            throw new ForbiddenError('permission_denied', undefined, 'parentsDb.errors.forbidden');
          }
          throw new NotFoundError('parent_post', id);
        }
        if (row.status !== 'pending' && row.status !== 'published') {
          throw new ConflictError('parentsDb.errors.invalidState');
        }
        const next: ParentPostRow = { ...row, status: 'withdrawn' };
        db.transaction(() => {
          db.upsert('parentPosts', next);
          audit(subject, 'parent_post.withdrawn', next, 'parentPostWithdrawn');
        });
        return toPost(next, true);
      }),

    approve: (id) =>
      mockCall(() => {
        const subject = requireSubject();
        requireActive(subject);
        const row = lockForReview(subject, id);
        const now = clock.nowIso();
        const next: ParentPostRow = {
          ...row,
          status: 'published',
          publishedAt: now,
          decidedBy: subject.userId,
          decidedAt: now,
        };
        db.transaction(() => {
          db.upsert('parentPosts', next);
          audit(subject, 'parent_post.approved', next, 'parentPostApproved');
          notifyAuthor(next, 'parentPostApproved', subject.userId);
        });
        return toPost(next);
      }),

    reject: (id, reason) =>
      mockCall(() => {
        const subject = requireSubject();
        requireActive(subject);
        const row = lockForReview(subject, id);
        const text = reason.trim();
        if (
          text.length < PARENT_POST_LIMITS.reasonMin ||
          text.length > PARENT_POST_LIMITS.reasonMax
        ) {
          throw new ValidationError({ reason: 'parentsDb.errors.reasonLength' });
        }
        const now = clock.nowIso();
        const next: ParentPostRow = {
          ...row,
          status: 'rejected',
          decidedBy: subject.userId,
          decidedAt: now,
          rejectReason: text,
        };
        db.transaction(() => {
          db.upsert('parentPosts', next);
          audit(subject, 'parent_post.rejected', next, 'parentPostRejected');
          notifyAuthor(next, 'parentPostRejected', subject.userId);
        });
        return toPost(next);
      }),

    minorPushList: () =>
      mockCall(() => {
        const parentId = minorPushParent(requireSubject());
        if (!parentId) return [];
        return minorPushChildren(parentId)
          .sort()
          .map((id) => toMinorPush(id));
      }),

    setMinorPush: (childId, allOff, offCategories) =>
      mockCall(() => {
        const subject = requireSubject();
        const parentId = minorPushParent(subject);
        if (!parentId) throw new ForbiddenError('permission_denied');
        if (!minorPushChildren(parentId).includes(childId)) {
          throw new NotFoundError('member', childId);
        }
        if (offCategories.some((c) => !(PUSH_SWITCH_CATEGORIES as readonly string[]).includes(c))) {
          throw new ValidationError(
            { categories: 'dbCore.errors.invalidInput' },
            'dbCore.errors.invalidInput',
          );
        }
        const categories = [...new Set(offCategories)].sort();
        const child = db.get('members', childId);
        db.transaction(() => {
          db.upsert('minorPushControls', {
            id: childId,
            allOff,
            offCategories: categories,
            updatedBy: parentId,
            updatedAt: clock.nowIso(),
          });
          appendAudit(subject, {
            action: 'parent.minor_push_changed',
            entityType: 'member',
            entityId: childId,
            chapterId: child?.chapterId ?? null,
            summary: msg('messages.audit.minorPushChanged'),
            metadata: { allOff, categories },
          });
        });
        return toMinorPush(childId);
      }),
  };
}
