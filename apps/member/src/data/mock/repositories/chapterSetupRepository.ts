import { can } from '@/auth/policy';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@/data/errors';
import type { ChapterSetupRepository } from '@/data/repositories';
import { appendAudit, db, mockCall, requireSubject, type SetupAnswerRecord } from '@/data/store';
import type { ID, Subject } from '@/domain';
import { SETUP_MAX_DEFERRALS } from '@/domain/types/chapterSetup';
import type {
  ChapterSetupGaps,
  SetupAnswer,
  SetupPerson,
  SetupProgress,
} from '@/domain/types/chapterSetup';
import { CHAPTER_PANEL_OFFICES, isOfficeCode, officeDefinition } from '@/domain/offices';
import { clock } from '@/lib/clock';
import { createId } from '@/lib/ids';
import { paths } from '@/lib/routes';

import { msg } from '../helpers';
import {
  candidateOf,
  chapterChairmen,
  holdsAtSystem,
  holdsRole,
  holderOf,
  isGovernanceAdmin,
  officeToday,
  openTerm,
  personJson,
  personUserOf,
} from '../services/governance';
import { notifyUsers } from '../services/notify';
import { subjectForUser } from '../services/subjects';

import { checkRecordRule, recordOfficeCore } from './officeRepository';

/**
 * Mock `ChapterSetupRepository` (M2e.5): the twin of `chapter_setup_gaps`, `answer_chapter_setup`,
 * `review_chapter_setup` and `chapter_setup_defer` (band 94, rule 6).
 */

function chapterExists(chapterId: ID): boolean {
  const chapter = db.get('chapters', chapterId);
  return !!chapter && (chapter.kind ?? 'chapter') === 'chapter';
}

/** `internal.chapter_setup_may_answer`. */
function mayAnswer(subject: Subject, chapterId: ID): boolean {
  return can(subject, 'chapter.setup.answer', { chapterId }) && chapterExists(chapterId);
}

/** `internal.chapter_setup_may_review`. */
function mayReview(subject: Subject, chapterId: ID): boolean {
  return (
    holdsAtSystem(subject, 'office.record') ||
    holdsRole(subject.userId, 'ch_chairman', chapterId) ||
    (chapterChairmen(chapterId).length === 0 && isGovernanceAdmin(subject))
  );
}

function answerJson(a: SetupAnswerRecord): SetupAnswer {
  return {
    id: a.id,
    chapterId: a.chapterId,
    kind: a.kind,
    officeCode: a.officeCode && isOfficeCode(a.officeCode) ? a.officeCode : null,
    person: personJson(a.personId, a.userId),
    answer: a.answer,
    startsOn: a.startsOn,
    status: a.status,
    termId: a.termId,
    createdAt: a.createdAt,
    answeredBy: personJson(null, a.answeredBy),
  };
}

function progressOf(userId: ID, chapterId: ID): SetupProgress {
  const row = db.get('setupProgress', `${userId}:${chapterId}`);
  return { deferrals: row?.deferrals ?? 0, completedAt: row?.completedAt ?? null };
}

function peopleOf(chapterId: ID): SetupPerson[] {
  const people: SetupPerson[] = [];
  for (const p of db.find('personRecords', (r) => r.chapterId === chapterId)) {
    const candidate = candidateOf(p.id, null);
    if (!candidate || (candidate.status !== 'active' && candidate.status !== 'pending')) continue;
    const user = personUserOf(p.id, null);
    people.push({
      personId: p.id,
      userId: user,
      displayName: holderOf(p.id, null).displayName,
      memberType: candidate.memberType,
      hasAccount: user !== null,
    });
  }
  for (const m of db.find('members', (x) => x.chapterId === chapterId)) {
    const status = db.get('users', m.userId)?.status;
    if ((status !== 'active' && status !== 'pending') || m.memberType === 'parent') continue;
    if (db.find('personRecords', (r) => r.claimedUserId === m.userId).length > 0) continue;
    people.push({
      personId: null,
      userId: m.userId,
      displayName: m.displayName,
      memberType: m.memberType,
      hasAccount: true,
    });
  }
  return people.sort((a, b) => a.displayName.en.localeCompare(b.displayName.en));
}

function invalid(field: string): ValidationError {
  return new ValidationError({ [field]: 'validation.invalid' }, 'dbCore.errors.invalidInput');
}

/** `internal.chapter_setup_apply`: records the office through the core, basis gap_answer. */
function apply(subject: Subject, a: SetupAnswerRecord): ID {
  if (!a.officeCode || !isOfficeCode(a.officeCode)) throw invalid('officeCode');
  const result = recordOfficeCore(subject, {
    chapterId: a.chapterId,
    officeCode: a.officeCode,
    personId: a.personId,
    userId: a.userId,
    startsOn: a.startsOn ?? officeToday(),
    basis: 'gap_answer',
    minutesId: null,
    gapAnswerId: a.id,
    reason: null,
    viaGap: true,
  });
  return result.term.id;
}

function auditAnswer(
  subject: Subject,
  action: 'chapter_setup.answered' | 'chapter_setup.applied' | 'chapter_setup.rejected',
  a: SetupAnswerRecord,
  key: string,
  metadata: Record<string, unknown>,
) {
  appendAudit(subject, {
    action,
    entityType: 'chapter_setup',
    entityId: a.id,
    chapterId: a.chapterId,
    summary: msg(key),
    metadata: { answerId: a.id, ...metadata },
  });
}

export function createMockChapterSetupRepository(): ChapterSetupRepository {
  return {
    gaps: (chapterId) =>
      mockCall((): ChapterSetupGaps => {
        const subject = requireSubject();
        if (!mayAnswer(subject, chapterId) && !mayReview(subject, chapterId)) {
          throw new ForbiddenError('permission_denied', 'chapter.setup.answer');
        }
        const review = mayReview(subject, chapterId);
        return {
          chapterId,
          vacantOffices: CHAPTER_PANEL_OFFICES.filter((code) => !openTerm(chapterId, code)),
          people: peopleOf(chapterId),
          pending: review
            ? db
                .find('setupAnswers', (a) => a.chapterId === chapterId && a.status === 'pending')
                .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
                .map(answerJson)
            : [],
          canReview: review,
          progress: progressOf(subject.userId, chapterId),
        };
      }),

    answer: (chapterId, answers) =>
      mockCall((): SetupAnswer[] => {
        const subject = requireSubject();
        if (!Array.isArray(answers) || answers.length < 1 || answers.length > 30) {
          throw invalid('answers');
        }
        if (!mayAnswer(subject, chapterId)) {
          throw new ForbiddenError('permission_denied', 'chapter.setup.answer');
        }
        const out: SetupAnswer[] = [];
        db.transaction(() => {
          for (const x of answers) {
            if (
              x.kind === 'office_holder' &&
              (!isOfficeCode(x.officeCode) || officeDefinition(x.officeCode).level === 'national')
            ) {
              throw invalid('officeCode');
            }
            if (
              (x.kind === 'office_holder' && !['person', 'vacant', 'unknown'].includes(x.answer)) ||
              (x.kind === 'person_active' && !['active', 'inactive'].includes(x.answer)) ||
              ((x.answer === 'person' || x.kind === 'person_active') && !x.personId && !x.userId)
            ) {
              throw invalid('answers');
            }
            const pending =
              (x.kind === 'office_holder' && x.answer === 'person') || x.kind === 'person_active';
            let a: SetupAnswerRecord = db.upsert('setupAnswers', {
              id: createId('sa'),
              chapterId,
              answeredBy: subject.userId,
              kind: x.kind,
              officeCode: x.kind === 'office_holder' ? (x.officeCode ?? null) : null,
              personId: x.personId ?? null,
              userId: x.userId ?? null,
              answer: x.answer,
              startsOn: x.startsOn ?? null,
              status: pending ? 'pending' : 'applied',
              termId: null,
              reviewedBy: null,
              createdAt: clock.nowIso(),
            });
            auditAnswer(subject, 'chapter_setup.answered', a, 'governanceDb.audit.setupAnswered', {
              kind: a.kind,
              officeCode: a.officeCode,
              answer: a.answer,
              status: a.status,
            });
            if (
              a.kind === 'office_holder' &&
              a.answer === 'person' &&
              a.officeCode &&
              isOfficeCode(a.officeCode) &&
              checkRecordRule(
                subject,
                {
                  chapterId,
                  officeCode: a.officeCode,
                  personId: a.personId,
                  userId: a.userId,
                  basis: 'gap_answer',
                  minutesId: null,
                },
                true,
              ).allowed
            ) {
              const termId = apply(subject, a);
              a = db.upsert('setupAnswers', {
                ...a,
                status: 'applied',
                termId,
                reviewedBy: subject.userId,
              });
              auditAnswer(subject, 'chapter_setup.applied', a, 'governanceDb.audit.setupApplied', {
                officeCode: a.officeCode,
                termId,
              });
            }
            out.push(answerJson(a));
          }
          const key = `${subject.userId}:${chapterId}`;
          const progress = db.get('setupProgress', key);
          db.upsert('setupProgress', {
            id: key,
            userId: subject.userId,
            chapterId,
            deferrals: progress?.deferrals ?? 0,
            completedAt: clock.nowIso(),
          });
          if (out.some((a) => a.status === 'pending')) {
            const chairmen = chapterChairmen(chapterId);
            const admins = chairmen.length
              ? chairmen
              : db
                  .find('members', () => true)
                  .map((m) => m.userId)
                  .filter((u) => {
                    const s = subjectForUser(u);
                    return !!s && isGovernanceAdmin(s);
                  });
            notifyUsers(admins, {
              category: 'approvals',
              title: msg('governanceDb.notifications.setupPending.title'),
              body: msg('governanceDb.notifications.setupPending.body'),
              link: {
                to: paths.chapterOffices(),
                entityType: 'chapter_setup',
                entityId: chapterId,
              },
              actorId: subject.userId,
            });
          }
        });
        return out;
      }),

    review: (answerId, decision) =>
      mockCall((): SetupAnswer => {
        const subject = requireSubject();
        if (decision !== 'apply' && decision !== 'reject') throw invalid('decision');
        const a = db.get('setupAnswers', answerId);
        if (!a || !mayReview(subject, a.chapterId))
          throw new NotFoundError('chapter_setup', answerId);
        if (a.status !== 'pending')
          throw new ConflictError('governanceDb.errors.invalidTransition');
        let next!: SetupAnswerRecord;
        db.transaction(() => {
          const termId =
            decision === 'apply' && a.kind === 'office_holder' ? apply(subject, a) : null;
          next = db.upsert('setupAnswers', {
            ...a,
            status: decision === 'apply' ? 'applied' : 'rejected',
            termId,
            reviewedBy: subject.userId,
          });
          auditAnswer(
            subject,
            decision === 'apply' ? 'chapter_setup.applied' : 'chapter_setup.rejected',
            next,
            decision === 'apply'
              ? 'governanceDb.audit.setupApplied'
              : 'governanceDb.audit.setupRejected',
            { officeCode: next.officeCode, termId },
          );
        });
        return answerJson(next);
      }),

    defer: (chapterId) =>
      mockCall((): SetupProgress => {
        const subject = requireSubject();
        if (!mayAnswer(subject, chapterId)) {
          throw new ForbiddenError('permission_denied', 'chapter.setup.answer');
        }
        const key = `${subject.userId}:${chapterId}`;
        const row = db.get('setupProgress', key);
        const saved = db.upsert('setupProgress', {
          id: key,
          userId: subject.userId,
          chapterId,
          deferrals: Math.min((row?.deferrals ?? 0) + 1, SETUP_MAX_DEFERRALS),
          completedAt: row?.completedAt ?? null,
        });
        return { deferrals: saved.deferrals, completedAt: saved.completedAt };
      }),
  };
}
