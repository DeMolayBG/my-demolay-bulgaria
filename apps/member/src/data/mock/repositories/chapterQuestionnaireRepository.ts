import { can } from '@/auth/policy';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@/data/errors';
import type { ChapterQuestionnaireRepository } from '@/data/repositories';
import {
  appendAudit,
  db,
  mockCall,
  requireSubject,
  type QuestionnaireResponseRecord,
} from '@/data/store';
import type {
  ChapterQuestionnaire,
  QuestionnaireAnswers,
  QuestionnaireEvent,
  QuestionnaireReview,
  Subject,
} from '@/domain';
import { answeredFields, checkQuestionnaireInput } from '@/domain/rules';
import { clock } from '@/lib/clock';

import { msg } from '../helpers';
import { parentChapterIds, questionnaireChapterIds } from '../services/parentChapters';

/**
 * Beta chapter questionnaire — emulated `chapter_questionnaire_*` RPCs. A person reads and writes
 * only their own answer; the system administrator (`system.manage`) reads all of them, marks a
 * chapter reviewed and flips the switch. Free text never goes into the audit log.
 */

function assertAdmin(subject: Subject): void {
  if (!can(subject, 'system.manage'))
    throw new ForbiddenError('permission_denied', 'system.manage');
}

/** Published chapter events that have not started yet (what the person may pick as "wrong"). */
function upcomingEvents(chapterId: string): QuestionnaireEvent[] {
  const now = clock.now().getTime();
  return db
    .find(
      'events',
      (e) =>
        e.chapterId === chapterId &&
        e.scope === 'chapter' &&
        e.status === 'published' &&
        Date.parse(e.startsAt) >= now,
    )
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.id.localeCompare(b.id))
    .map((e) => ({
      id: e.id,
      title: {
        en: e.translations.en?.title ?? e.translations.bg?.title ?? '',
        bg: e.translations.bg?.title ?? e.translations.en?.title ?? '',
      },
      startsAt: e.startsAt,
    }));
}

function toAnswers(record: QuestionnaireResponseRecord): QuestionnaireAnswers {
  return { ...record.input, updatedAt: record.updatedAt };
}

function formFor(subject: Subject, chapterId: string | null): ChapterQuestionnaire {
  const enabled = db.getMeta('chapterQuestionnaireOn');
  const chapter = chapterId ? db.get('chapters', chapterId) : undefined;
  if (!chapter) {
    return {
      enabled,
      chapterId: null,
      chapter: null,
      answered: false,
      answers: null,
      upcomingEvents: [],
    };
  }
  const record = db.get('questionnaireResponses', `${subject.userId}:${chapter.id}`);
  const founded = chapter.foundedAt ? Number.parseInt(chapter.foundedAt.slice(0, 4), 10) : null;
  return {
    enabled,
    chapterId: chapter.id,
    chapter: {
      name: chapter.name,
      schedule: chapter.meeting?.schedule ?? null,
      venue: chapter.meeting?.venue ?? null,
      address: chapter.meeting?.address ?? null,
      description: chapter.description,
      foundedYear: founded,
    },
    answered: !!record,
    answers: record ? toAnswers(record) : null,
    upcomingEvents: canReadEvents(subject, chapter.id) ? upcomingEvents(chapter.id) : [],
  };
}

/** The person's questionnaire chapters that exist (a parent: the children's chapters, owner 2027-01-02). */
function chaptersOf(subject: Subject): string[] {
  const member = db.require('members', subject.userId, 'member');
  return questionnaireChapterIds(member).filter((id) => db.get('chapters', id) !== undefined);
}

/**
 * `event.read` on the chapter. The policy resolves a parent's chapter grants against the own chapter only, so a
 * parent's other children's chapters are added here, as SQL does (internal.effective_grants_raw, 20260101986110).
 */
function canReadEvents(subject: Subject, chapterId: string): boolean {
  if (can(subject, 'event.read', { chapterId })) return true;
  if (subject.memberType !== 'parent') return false;
  const member = db.require('members', subject.userId, 'member');
  return can(subject, 'event.read') && parentChapterIds(member).includes(chapterId);
}

export function createMockChapterQuestionnaireRepository(): ChapterQuestionnaireRepository {
  return {
    forms: () =>
      mockCall((): ChapterQuestionnaire[] => {
        const subject = requireSubject();
        const chapters = chaptersOf(subject);
        if (chapters.length === 0) return [formFor(subject, null)];
        return chapters.map((id) => formFor(subject, id));
      }),

    save: (input, chapterId) =>
      mockCall((): ChapterQuestionnaire => {
        const subject = requireSubject();
        if (!db.getMeta('chapterQuestionnaireOn')) {
          throw new ConflictError('chapterQuestionnaire.errors.disabled');
        }
        const chapters = chaptersOf(subject);
        if (chapters.length === 0) throw new ConflictError('chapterQuestionnaire.errors.noChapter');
        if (chapterId !== undefined && !chapters.includes(chapterId)) {
          throw new ValidationError({ chapterId: 'validation.invalid' });
        }
        const chapter = db.require('chapters', chapterId ?? chapters[0] ?? '', 'chapter');
        const events = db.find(
          'events',
          (e) => e.chapterId === chapter.id && e.status === 'published',
        );
        const { value, errors } = checkQuestionnaireInput(input, {
          eventIds: events.map((e) => e.id),
          thisYear: clock.now().getUTCFullYear(),
        });
        if (Object.keys(errors).length > 0) throw new ValidationError(errors);
        const id = `${subject.userId}:${chapter.id}`;
        db.transaction(() => {
          db.upsert('questionnaireResponses', {
            id,
            userId: subject.userId,
            chapterId: chapter.id,
            input: value,
            updatedAt: clock.nowIso(),
          });
          appendAudit(subject, {
            action: 'chapter_questionnaire.saved',
            entityType: 'chapter',
            entityId: chapter.id,
            chapterId: chapter.id,
            summary: msg('chapterQuestionnaire.audit.saved'),
            metadata: { fields: answeredFields(value) },
          });
        });
        return formFor(subject, chapter.id);
      }),

    overview: () =>
      mockCall(() => {
        assertAdmin(requireSubject());
        const responses = db.list('questionnaireResponses');
        const items = db
          .find('chapters', (c) => (c.kind ?? 'chapter') === 'chapter')
          .sort((a, b) => a.name.en.localeCompare(b.name.en) || a.id.localeCompare(b.id))
          .map((chapter) => {
            const answers = responses.filter((r) => r.chapterId === chapter.id);
            const last =
              answers
                .map((r) => r.updatedAt)
                .sort()
                .at(-1) ?? null;
            const reviewedAt = db.get('questionnaireReviews', chapter.id)?.reviewedAt ?? null;
            return {
              chapterId: chapter.id,
              name: chapter.name,
              answerCount: answers.length,
              lastAnswerAt: last,
              reviewedAt,
              needsReview: last !== null && (reviewedAt === null || last > reviewedAt),
            };
          });
        return { enabled: db.getMeta('chapterQuestionnaireOn'), items };
      }),

    review: (chapterId) =>
      mockCall((): QuestionnaireReview => {
        assertAdmin(requireSubject());
        const chapter = db.get('chapters', chapterId);
        if (!chapter) throw new NotFoundError('chapter', chapterId);
        const answers = db
          .find('questionnaireResponses', (r) => r.chapterId === chapterId)
          .sort(
            (a, b) => a.updatedAt.localeCompare(b.updatedAt) || a.userId.localeCompare(b.userId),
          )
          .map((record) => {
            const member = db.require('members', record.userId, 'member');
            return {
              respondent: member.displayName,
              memberType: member.memberType,
              answers: toAnswers(record),
            };
          });
        return {
          chapterId,
          chapter,
          reviewedAt: db.get('questionnaireReviews', chapterId)?.reviewedAt ?? null,
          upcomingEvents: upcomingEvents(chapterId),
          answers,
        };
      }),

    markReviewed: (chapterId, reviewed) =>
      mockCall(() => {
        const subject = requireSubject();
        assertAdmin(subject);
        if (!db.get('chapters', chapterId)) throw new NotFoundError('chapter', chapterId);
        db.transaction(() => {
          if (reviewed) {
            db.upsert('questionnaireReviews', {
              id: chapterId,
              reviewedAt: clock.nowIso(),
              reviewedBy: subject.userId,
            });
          } else {
            db.remove('questionnaireReviews', chapterId);
          }
          appendAudit(subject, {
            action: 'chapter_questionnaire.reviewed',
            entityType: 'chapter',
            entityId: chapterId,
            chapterId,
            summary: msg('chapterQuestionnaire.audit.reviewed'),
            metadata: { reviewed },
          });
        });
        return {
          chapterId,
          reviewedAt: db.get('questionnaireReviews', chapterId)?.reviewedAt ?? null,
        };
      }),

    setEnabled: (enabled) =>
      mockCall(() => {
        const subject = requireSubject();
        assertAdmin(subject);
        db.transaction(() => {
          db.setMeta('chapterQuestionnaireOn', enabled);
          appendAudit(subject, {
            action: 'chapter_questionnaire.switched',
            entityType: 'setting',
            entityId: 'chapter_questionnaire',
            chapterId: null,
            summary: msg('chapterQuestionnaire.audit.switched'),
            metadata: { enabled },
          });
        });
        return { enabled };
      }),
  };
}
