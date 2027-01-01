import { can, canViewResource, resourceTarget } from '@/auth/policy';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@/data/errors';
import type { ResourceRepository } from '@/data/repositories';
import { appendAudit, db, mockCall, requireSubject } from '@/data/store';
import type { ResourceReviewRow } from '@/data/store/schema';
import { DB_LIMITS } from '@/domain/limits';
import { libraryKindOf, needsSubmitConsent } from '@/domain/rules/resources';
import {
  computeTranslationStatus,
  fieldWithFallback,
  titleWithFallback,
} from '@/domain/rules/translations';
import {
  LIBRARY_FILE_TYPES,
  LIBRARY_BYLAWS_CATEGORY,
  LIBRARY_MEMBER_CATEGORIES,
  type AuditAction,
  type FileType,
  type ID,
  type LibrarySubmission,
  type Resource,
  type ResourceSubmitInput,
  type ResourceView,
  type Subject,
} from '@/domain';
import { clock } from '@/lib/clock';
import { createId } from '@/lib/ids';
import { paths } from '@/lib/routes';

import { msg } from '../helpers';
import { isLocalTo } from '../services/audience';
import { notifyUsers } from '../services/notify';
import { activeUserSubjects } from '../services/subjects';
import { toResourceView } from '../services/views';

/**
 * Member submissions to the library (M2g.3 and M2g.5), the mock twin of
 * `20260101960130_library_write_rpcs.sql`: the same checks in the same order, the same error keys,
 * one audit entry per action and the same notifications (the approvers' carries the chapter and the
 * type only; the uploader's never carries the rejection reason).
 */

const MIB = 1024 * 1024;
const MAX_PENDING = 10;

function reviewsOf(resourceId: ID): ResourceReviewRow[] {
  return db
    .list('resourceReviews')
    .filter((row) => row.resourceId === resourceId)
    .sort((a, b) => a.decidedAt.localeCompare(b.decidedAt) || a.id.localeCompare(b.id));
}

function isSubmission(resource: Resource): boolean {
  return db
    .list('resourceReviews')
    .some((row) => row.resourceId === resource.id && row.decision === 'submitted');
}

function toSubmission(resource: Resource): LibrarySubmission {
  const rows = reviewsOf(resource.id);
  const submitted = rows.find((row) => row.decision === 'submitted');
  const last = rows.filter((row) => row.decision !== 'submitted').at(-1);
  const state = resource.status === 'pending' ? 'pending' : (last?.decision ?? 'approved');
  return {
    resource: toResourceView(resource),
    state: state === 'submitted' ? 'pending' : state,
    reason: last?.decision === 'rejected' ? last.reason : null,
    submittedAt: submitted?.decidedAt ?? resource.createdAt,
    decidedAt: resource.status === 'pending' ? null : (last?.decidedAt ?? null),
  };
}

function addReview(
  resourceId: ID,
  decision: ResourceReviewRow['decision'],
  reviewerId: ID,
  at: string,
  reason: string | null = null,
): void {
  db.upsert('resourceReviews', {
    id: createId('rrv'),
    resourceId,
    decision,
    reason,
    reviewerId,
    decidedAt: at,
  });
}

function audit(subject: Subject, action: AuditAction, resource: Resource, key: string): void {
  appendAudit(subject, {
    action,
    entityType: 'resource',
    entityId: resource.id,
    chapterId: resource.chapterId,
    summary: msg(`messages.audit.${key}`),
    metadata: { category: resource.category },
  });
}

/** The chapter a member submits into: their own; national (the parents' section) for a parent. */
function targetChapter(subject: Subject): ID | null {
  return subject.memberType === 'parent' ? null : subject.homeChapterId;
}

function assertFile(fileType: string, size: number): asserts fileType is FileType {
  if (!(LIBRARY_FILE_TYPES as readonly string[]).includes(fileType)) {
    throw new ValidationError({ fileType: 'libraryDb.errors.typeNotAllowed' });
  }
  const kind = libraryKindOf(fileType);
  const mib =
    kind === 'image'
      ? DB_LIMITS.LIBRARY_IMAGE_MAX_MIB
      : kind === 'video'
        ? DB_LIMITS.LIBRARY_VIDEO_MAX_MIB
        : DB_LIMITS.LIBRARY_DOC_MAX_MIB;
  if (size < 1) throw new ValidationError({ fileSize: 'validation.invalidNumber' });
  if (size > mib * MIB) throw new ValidationError({ fileSize: 'libraryDb.errors.tooLarge' });
}

/** The file type from the name's extension (jpeg counts as jpg). */
export function libraryFileTypeOf(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  const extension = dot > 0 ? fileName.slice(dot + 1).toLowerCase() : '';
  return extension === 'jpeg' ? 'jpg' : extension;
}

function notifyApprovers(resource: Resource, actorId: ID): void {
  const target = resourceTarget(resource);
  const approvers = activeUserSubjects()
    .filter((u) => u.userId !== resource.uploadedBy && can(u.subject, 'resource.approve', target))
    .map((u) => u.userId);
  const chapter = resource.chapterId ? db.get('chapters', resource.chapterId) : undefined;
  const chapterName =
    resource.category === 'parents'
      ? { en: "the parents' section", bg: 'раздела за родители' }
      : chapter
        ? chapter.name
        : { en: 'the national library', bg: 'националната библиотека' };
  notifyUsers(approvers, {
    category: 'approvals',
    title: msg('messages.notifications.resourcePending.title'),
    body: msg('messages.notifications.resourcePending.body', {
      type: resource.fileType.toUpperCase(),
      chapter: chapterName,
    }),
    link: {
      to: paths.resources({ view: 'review' }),
      entityType: 'resource',
      entityId: resource.id,
    },
    actorId,
  });
}

function notifyApproved(resource: Resource, actorId: ID): void {
  notifyUsers([resource.uploadedBy], {
    category: 'approvals',
    title: msg('messages.notifications.resourceApproved.title'),
    body: msg('messages.notifications.resourceApproved.body'),
    link: { to: paths.resources({ view: 'mine' }), entityType: 'resource', entityId: resource.id },
    actorId,
  });
  const recipients = activeUserSubjects()
    .filter((u) => u.userId !== resource.uploadedBy && canViewResource(u.subject, resource))
    .filter((u) => resource.chapterId === null || isLocalTo(u.subject, [resource.chapterId]))
    .map((u) => u.userId);
  notifyUsers(recipients, {
    category: 'resources',
    title: msg('messages.notifications.resourceAdded.title', {
      title: titleWithFallback(resource.translations),
    }),
    body: msg('messages.notifications.resourceAdded.body', {
      description: fieldWithFallback(resource.translations, 'description'),
    }),
    link: {
      to: paths.resources({ q: titleWithFallback(resource.translations).en }),
      entityType: 'resource',
      entityId: resource.id,
    },
    actorId,
  });
}

/** Loads a submission for a review decision with the SQL gates, in the SQL order. */
function lockForReview(subject: Subject, resourceId: ID): Resource {
  const resource = db.get('resources', resourceId);
  if (!resource || !canViewResource(subject, resource)) {
    if (can(subject, 'resource.approve')) {
      throw new ForbiddenError('permission_denied', 'resource.approve');
    }
    throw new NotFoundError('resource', resourceId);
  }
  if (!can(subject, 'resource.approve', resourceTarget(resource))) {
    throw new ForbiddenError('permission_denied', 'resource.approve');
  }
  if (resource.uploadedBy === subject.userId) {
    throw new ForbiddenError('self_action', 'resource.approve', 'libraryDb.errors.ownItem');
  }
  if (resource.status !== 'pending') throw new ConflictError('libraryDb.errors.invalidState');
  return resource;
}

function translationsOf(input: ResourceSubmitInput): Resource['translations'] {
  const result: Resource['translations'] = {};
  for (const locale of ['en', 'bg'] as const) {
    const value = input.translations[locale];
    const title = value?.title.trim() ?? '';
    const description = value?.description.trim() ?? '';
    if (title || description) result[locale] = { title, description };
  }
  return result;
}

type SubmissionMethods = Pick<
  ResourceRepository,
  'submit' | 'withdraw' | 'approve' | 'reject' | 'listMine' | 'listPending'
>;

export function createMockSubmissionMethods(): SubmissionMethods {
  return {
    submit: (input, file) =>
      mockCall((): ResourceView => {
        const subject = requireSubject();
        const parent = subject.memberType === 'parent';
        if (parent && input.category !== 'parents') {
          throw new ValidationError({ category: 'libraryDb.errors.categoryNotAllowed' });
        }
        const chapterId = targetChapter(subject);
        // A chapter's by-laws: holders of chapter.setup.answer at their own chapter (SQL 20260101985320).
        const bylaws =
          input.category === LIBRARY_BYLAWS_CATEGORY &&
          !!chapterId &&
          can(subject, 'chapter.setup.answer', { chapterId });
        if (
          !parent &&
          !bylaws &&
          !(LIBRARY_MEMBER_CATEGORIES as readonly string[]).includes(input.category)
        ) {
          throw new ValidationError({ category: 'libraryDb.errors.categoryNotAllowed' });
        }
        if (
          !can(subject, 'resource.submit', chapterId ? resourceTarget({ chapterId }) : undefined)
        ) {
          throw new ForbiddenError('permission_denied', 'resource.submit');
        }
        const translations = translationsOf(input);
        if (!translations.en?.title && !translations.bg?.title) {
          throw new ValidationError({
            'translations.en.title': 'messages.validation.titleInOneLanguage',
          });
        }
        if (!/^\d{1,3}(\.\d{1,3}){0,2}$/.test(input.version.trim())) {
          throw new ValidationError({ version: 'messages.validation.versionFormat' });
        }
        const fileName = file.name.trim();
        const fileType = libraryFileTypeOf(fileName);
        assertFile(fileType, file.size);
        if (needsSubmitConsent(fileType) && !input.consent) {
          throw new ValidationError({ consent: 'libraryDb.errors.consentRequired' });
        }
        const pending = db
          .list('resources')
          .filter((r) => r.uploadedBy === subject.userId && r.status === 'pending').length;
        if (pending >= MAX_PENDING) throw new ConflictError('libraryDb.errors.tooManyPending');
        const now = clock.nowIso();
        const resource: Resource = {
          id: createId('res'),
          translations,
          translationStatus: computeTranslationStatus(
            'resource',
            undefined,
            undefined,
            translations,
            false,
          ),
          category: input.category,
          language: input.language,
          fileType,
          fileName,
          fileSize: file.size,
          version: input.version.trim(),
          chapterId,
          visibility: 'all_members',
          status: 'pending',
          uploadedBy: subject.userId,
          createdAt: now,
          updatedAt: now,
          archivedAt: null,
          downloadCount: 0,
        };
        db.transaction(() => {
          db.upsert('resources', resource);
          addReview(resource.id, 'submitted', subject.userId, now);
          appendAudit(subject, {
            action: 'resource.submitted',
            entityType: 'resource',
            entityId: resource.id,
            chapterId: resource.chapterId,
            summary: msg('messages.audit.resourceSubmitted'),
            metadata: { category: resource.category, fileType, consent: input.consent },
          });
          notifyApprovers(resource, subject.userId);
        });
        return toResourceView(resource);
      }),

    withdraw: (resourceId) =>
      mockCall((): ResourceView => {
        const subject = requireSubject();
        const resource = db.get('resources', resourceId);
        if (!resource || !canViewResource(subject, resource)) {
          throw new NotFoundError('resource', resourceId);
        }
        if (resource.uploadedBy !== subject.userId) {
          throw new ForbiddenError('permission_denied', 'resource.submit');
        }
        if (resource.status !== 'pending') throw new ConflictError('libraryDb.errors.invalidState');
        const now = clock.nowIso();
        const next: Resource = { ...resource, status: 'rejected', updatedAt: now };
        db.transaction(() => {
          db.upsert('resources', next);
          addReview(next.id, 'withdrawn', subject.userId, now);
          audit(subject, 'resource.withdrawn', next, 'resourceWithdrawn');
        });
        return toResourceView(next);
      }),

    approve: (resourceId) =>
      mockCall((): ResourceView => {
        const subject = requireSubject();
        const resource = lockForReview(subject, resourceId);
        // The demo has no stored bytes; the browser scrubbed the image before the mock saw it, so
        // the scrub mark of the server (image-scrub) is taken as present.
        const now = clock.nowIso();
        const next: Resource = { ...resource, status: 'active', updatedAt: now };
        db.transaction(() => {
          db.upsert('resources', next);
          addReview(next.id, 'approved', subject.userId, now);
          audit(subject, 'resource.approved', next, 'resourceApproved');
          notifyApproved(next, subject.userId);
        });
        return toResourceView(next);
      }),

    reject: (resourceId, reason) =>
      mockCall((): ResourceView => {
        const subject = requireSubject();
        const text = reason.trim();
        if (text.length < 5 || text.length > 300) {
          throw new ValidationError({ reason: 'libraryDb.errors.reasonLength' });
        }
        const resource = lockForReview(subject, resourceId);
        const now = clock.nowIso();
        const next: Resource = { ...resource, status: 'rejected', updatedAt: now };
        db.transaction(() => {
          db.upsert('resources', next);
          addReview(next.id, 'rejected', subject.userId, now, text);
          audit(subject, 'resource.rejected', next, 'resourceRejected');
          notifyUsers([next.uploadedBy], {
            category: 'approvals',
            title: msg('messages.notifications.resourceRejected.title'),
            body: msg('messages.notifications.resourceRejected.body'),
            link: {
              to: paths.resources({ view: 'mine' }),
              entityType: 'resource',
              entityId: next.id,
            },
            actorId: subject.userId,
          });
        });
        return toResourceView(next);
      }),

    listMine: () =>
      mockCall((): LibrarySubmission[] => {
        const subject = requireSubject();
        return db
          .list('resources')
          .filter((r) => r.uploadedBy === subject.userId && isSubmission(r))
          .map(toSubmission)
          .sort(
            (a, b) =>
              b.submittedAt.localeCompare(a.submittedAt) ||
              a.resource.id.localeCompare(b.resource.id),
          )
          .slice(0, 100);
      }),

    listPending: (chapterId) =>
      mockCall(() => {
        const subject = requireSubject();
        if (!can(subject, 'resource.approve')) {
          throw new ForbiddenError('permission_denied', 'resource.approve');
        }
        const all = db
          .list('resources')
          .filter((r) => r.status === 'pending' && r.uploadedBy !== subject.userId)
          .filter((r) => !chapterId || r.chapterId === chapterId)
          .filter((r) => can(subject, 'resource.approve', resourceTarget(r)))
          .map(toSubmission)
          .sort(
            (a, b) =>
              a.submittedAt.localeCompare(b.submittedAt) ||
              a.resource.id.localeCompare(b.resource.id),
          );
        return { items: all.slice(0, 100), total: all.length };
      }),
  };
}
