import { can } from '@/auth/policy';
import { ForbiddenError, NotFoundError, ValidationError } from '@/data/errors';
import type {
  EnquiryDetail,
  EnquiryRepository,
  EnquiryStatus,
  EnquirySummary,
} from '@/data/repositories/enquiryRepository';
import { appendAudit, db, mockCall, requireSubject, type EnquiryRecord } from '@/data/store';
import type { AuditAction, ID, Subject } from '@/domain';
import { clock } from '@/lib/clock';

import { chapterName, msg, personRef } from '../helpers';

/**
 * Mock `EnquiryRepository` (M5.7): the twin of 20260101996030_enquiries_rpcs.sql, with the same
 * error keys. An enquiry without a chapter is a national object, which no chapter role covers.
 */

const STATUSES: readonly EnquiryStatus[] = ['new', 'answered', 'closed'];

const AUDIT: Record<EnquiryStatus, { action: AuditAction; key: string }> = {
  answered: { action: 'enquiry.answered', key: 'enquiriesDb.audit.answered' },
  closed: { action: 'enquiry.closed', key: 'enquiriesDb.audit.closed' },
  new: { action: 'enquiry.reopened', key: 'enquiriesDb.audit.reopened' },
};

/** `internal.enquiry_caller`. */
function caller(): Subject {
  const subject = requireSubject();
  if (!can(subject, 'enquiry.manage')) {
    throw new ForbiddenError(
      'missing_permission',
      'enquiry.manage',
      'enquiriesDb.errors.forbidden',
    );
  }
  return subject;
}

/** `internal.enquiry_may`. */
const may = (subject: Subject, chapterId: ID | null) =>
  can(
    subject,
    'enquiry.manage',
    chapterId ? { chapterId } : { chapterId: null, level: 'national' },
  );

/** `internal.enquiry_load`: unknown and out of scope answer the same. */
function load(subject: Subject, id: ID): EnquiryRecord {
  const e = db.get('enquiries', id);
  if (!e || !may(subject, e.chapterId)) throw new NotFoundError('enquiry', id);
  return e;
}

const summaryJson = (e: EnquiryRecord): EnquirySummary => ({
  id: e.id,
  enquirer: e.enquirer,
  ageBand: e.ageBand,
  chapterId: e.chapterId,
  chapterName: chapterName(e.chapterId),
  firstName: e.firstName,
  lastName: e.lastName,
  locale: e.locale,
  status: e.status,
  createdAt: e.createdAt,
  answeredAt: e.answeredAt,
});

const detailJson = (e: EnquiryRecord): EnquiryDetail => ({
  ...summaryJson(e),
  email: e.email,
  phone: e.phone,
  parentEmail: e.parentEmail,
  parentPhone: e.parentPhone,
  message: e.message,
  answeredBy: e.answeredBy ? personRef(e.answeredBy) : null,
});

function audit(subject: Subject, action: AuditAction, e: EnquiryRecord, key: string): void {
  appendAudit(subject, {
    action,
    entityType: 'enquiry',
    entityId: e.id,
    chapterId: e.chapterId,
    summary: msg(key),
    metadata: { enquiryId: e.id },
  });
}

export function createMockEnquiryRepository(): EnquiryRepository {
  return {
    list: (filter = {}) =>
      mockCall(() => {
        const subject = caller();
        if (filter.status && !STATUSES.includes(filter.status)) {
          throw new ValidationError(
            { status: 'enquiriesDb.errors.invalidInput' },
            'enquiriesDb.errors.invalidInput',
          );
        }
        const limit = Math.min(Math.max(filter.limit ?? 50, 1), 100);
        const visible = db.find(
          'enquiries',
          (e) =>
            may(subject, e.chapterId) && (!filter.chapterId || e.chapterId === filter.chapterId),
        );
        const items = visible
          .filter(
            (e) =>
              (!filter.status || e.status === filter.status) &&
              (!filter.before || e.createdAt < filter.before),
          )
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
          .slice(0, limit)
          .map(summaryJson);
        return { items, newCount: visible.filter((e) => e.status === 'new').length };
      }),

    get: (id) => mockCall(() => detailJson(load(caller(), id))),

    setStatus: (id, status) =>
      mockCall(() => {
        const subject = caller();
        if (!STATUSES.includes(status)) {
          throw new ValidationError(
            { status: 'enquiriesDb.errors.invalidInput' },
            'enquiriesDb.errors.invalidInput',
          );
        }
        const current = load(subject, id);
        // the status it already has changes and records nothing
        if (current.status === status) return detailJson(current);
        const next: EnquiryRecord = {
          ...current,
          status,
          // answered sets who and when; new clears them; closed keeps what is there
          ...(status === 'answered' && { answeredAt: clock.nowIso(), answeredBy: subject.userId }),
          ...(status === 'new' && { answeredAt: null, answeredBy: null }),
        };
        db.transaction(() => {
          db.upsert('enquiries', next);
          audit(subject, AUDIT[status].action, next, AUDIT[status].key);
        });
        return detailJson(next);
      }),

    delete: (id) =>
      mockCall(() => {
        const subject = caller();
        const e = load(subject, id);
        db.transaction(() => {
          db.remove('enquiries', id);
          audit(subject, 'enquiry.deleted', e, 'enquiriesDb.audit.deleted');
        });
      }),
  };
}
