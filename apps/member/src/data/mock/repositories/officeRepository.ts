import { can, canEndElectedOffice } from '@/auth/policy';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@/data/errors';
import type { OfficeRepository } from '@/data/repositories';
import { appendAudit, db, mockCall, requireSubject, type OfficeTermRecord } from '@/data/store';
import type { ID, Subject } from '@/domain';
import { DB_LIMITS } from '@/domain/limits';
import {
  CHAPTER_PANEL_OFFICES,
  addDays,
  canRecordOffice,
  officeDefinition,
  officePersonOk,
  termEnd,
} from '@/domain/offices';
import {
  OFFICE_CODES,
  type ChapterOfficers,
  type OfficeCheck,
  type OfficeCode,
  type RecordOfficeInput,
  type RecordOfficeResult,
} from '@/domain/types/offices';
import { vmsg } from '@/i18n/validation';
import { clock } from '@/lib/clock';
import { createId } from '@/lib/ids';
import { paths } from '@/lib/routes';

import { msg } from '../helpers';
import {
  candidateOf,
  capacitiesOf,
  holdsAtSystem,
  isSelf,
  officeTarget,
  officeToday,
  openTerm,
  personRecordOf,
  personUserOf,
  projectOffice,
  termView,
  unprojectOffice,
  maySeeOfficeRecord,
} from '../services/governance';
import { notifyUsers } from '../services/notify';

/**
 * Mock `OfficeRepository` (M2e.2): the twin of `record_office`, `end_office`,
 * `correct_office_term`, `list_office_terms` and `chapter_officers` (band 94). Rules 1 to 5, 10 and
 * 11 of M2e.1 in the SQL order: identity, validation, lock, authorise, write, audit, notify.
 */

const REQUEST_RESULTS = new Map<string, unknown>();

function chapterExists(chapterId: ID): boolean {
  const chapter = db.get('chapters', chapterId);
  return !!chapter && (chapter.kind ?? 'chapter') === 'chapter';
}

/** Do approved minutes of the chapter hold a decision of one of the kinds for this office and person? */
export function minutesDecide(
  minutesId: ID | null | undefined,
  chapterId: ID,
  officeCode: OfficeCode,
  personId: ID | null,
  userId: ID | null,
  kinds: readonly string[],
): boolean {
  if (!minutesId) return false;
  const minutes = db.get('minutes', minutesId);
  if (!minutes || minutes.chapterId !== chapterId || minutes.status !== 'approved') return false;
  return minutes.decisions.some(
    (d) =>
      d.officeCode === officeCode &&
      kinds.includes(d.kind) &&
      ((personId !== null && d.personId === personId) || (userId !== null && d.userId === userId)),
  );
}

type RuleInput = Pick<
  RecordOfficeInput,
  'chapterId' | 'officeCode' | 'personId' | 'userId' | 'basis' | 'minutesId'
>;

/** Rule 1 for the acting subject (`internal.can_record_office`). */
export function checkRecordRule(subject: Subject, input: RuleInput, viaGap = false): OfficeCheck {
  const user = personUserOf(input.personId, input.userId);
  const person = personRecordOf(input.personId, input.userId);
  return canRecordOffice(
    {
      userId: subject.userId,
      // a holder of a recording office at the chapter has the right there (20260101940090)
      canRecordHere:
        can(subject, 'office.record', officeTarget(input.chapterId)) ||
        capacitiesOf(subject, input.chapterId).length > 0,
      canRecordAnywhere: can(subject, 'office.record'),
      isSysadmin: holdsAtSystem(subject, 'office.record'),
      mayEndElected: canEndElectedOffice(subject),
      capacities: capacitiesOf(subject, input.chapterId),
    },
    {
      officeCode: input.officeCode,
      chapterId: input.chapterId,
      isSelf: isSelf(subject.userId, person, user),
      basis: input.basis,
      viaGap,
      minutesDecide: (kinds) =>
        input.chapterId !== null &&
        minutesDecide(input.minutesId, input.chapterId, input.officeCode, person, user, kinds),
    },
  );
}

function validateRecordInput(input: RecordOfficeInput): void {
  const today = officeToday();
  if (!(OFFICE_CODES as readonly string[]).includes(input.officeCode)) {
    throw new ValidationError({ officeCode: 'validation.invalid' }, 'dbCore.errors.invalidInput');
  }
  if ((input.officeCode === 'nat_mc') !== (input.chapterId === null)) {
    throw new ValidationError({ chapterId: 'validation.invalid' }, 'dbCore.errors.invalidInput');
  }
  if (input.chapterId !== null && !chapterExists(input.chapterId)) {
    throw new NotFoundError('chapter', input.chapterId);
  }
  if (!input.personId && !input.userId) {
    throw new ValidationError({ person: 'validation.required' }, 'dbCore.errors.invalidInput');
  }
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(input.startsOn ?? '') ||
    input.startsOn < addDays(today, -730) ||
    input.startsOn > addDays(today, 366)
  ) {
    throw new ValidationError(
      { startsOn: 'governanceDb.errors.startDate' },
      'governanceDb.errors.startDate',
    );
  }
}

export interface OfficeCoreInput {
  chapterId: ID | null;
  officeCode: OfficeCode;
  personId: ID | null;
  userId: ID | null;
  startsOn: string;
  basis: OfficeTermRecord['basis'];
  minutesId: ID | null;
  gapAnswerId: ID | null;
  reason: string | null;
  viaGap: boolean;
}

/** `internal.office_record_core`, shared with the gap-answer path (M2e.5). */
export function recordOfficeCore(subject: Subject, input: OfficeCoreInput): RecordOfficeResult {
  const user = personUserOf(input.personId, input.userId);
  const person = personRecordOf(input.personId, input.userId);
  const denied = checkRecordRule(subject, input, input.viaGap);
  if (!denied.allowed) {
    throw new ForbiddenError(denied.reason ?? 'permission_denied', 'office.record');
  }
  const ineligible = officePersonOk(input.officeCode, input.chapterId, candidateOf(person, user));
  if (ineligible === 'not_found') throw new NotFoundError('person', person ?? user ?? '');
  if (ineligible) {
    throw new ValidationError(
      { person: 'governanceDb.errors.ineligible' },
      'governanceDb.errors.ineligible',
    );
  }
  if (
    input.officeCode === 'mc' &&
    db
      .find('officeTerms', (t) => t.officeCode === 'mc' && t.closedOn === null)
      .some(
        (t) =>
          t.chapterId !== input.chapterId &&
          ((person !== null && t.personId === person) || (user !== null && t.userId === user)),
      )
  ) {
    throw new ConflictError('governanceDb.errors.mcElsewhere');
  }
  const today = officeToday();
  const id = createId('term');
  let closedTermId: ID | null = null;
  let projectedRole: RecordOfficeResult['projectedRole'] = null;
  let closedManual: ID[] = [];
  let created!: OfficeTermRecord;
  db.transaction(() => {
    const old = openTerm(input.chapterId, input.officeCode);
    if (old) {
      const closedOn = [addDays(input.startsOn, -1), today, addDays(old.startsOn, -1)]
        .sort()
        .at(-1)!;
      const closed = db.upsert('officeTerms', {
        ...old,
        closedOn,
        closeReason: 'succeeded',
        closedBy: subject.userId,
      });
      unprojectOffice(closed, subject);
      closedTermId = old.id;
    }
    created = db.upsert('officeTerms', {
      id,
      chapterId: input.chapterId,
      officeCode: input.officeCode,
      personId: person,
      userId: user,
      startsOn: input.startsOn,
      endsOn: termEnd(input.startsOn),
      closedOn: null,
      closeReason: null,
      basis: input.basis,
      minutesId: input.minutesId,
      gapAnswerId: input.gapAnswerId,
      recordedBy: subject.userId,
      reason: input.reason,
      createdAt: clock.nowIso(),
      closedBy: null,
      closeNote: null,
    });
    const projection = projectOffice(created, subject);
    if (projection.assignment) {
      projectedRole = projection.assignment.role;
      closedManual = projection.closedManual;
    }
    const memberChapter = user ? (db.get('members', user)?.chapterId ?? null) : null;
    appendAudit(subject, {
      action: 'office.recorded',
      entityType: 'office_term',
      entityId: id,
      chapterId: input.chapterId ?? memberChapter,
      summary: msg('governanceDb.audit.officeRecorded'),
      metadata: {
        termId: id,
        officeCode: input.officeCode,
        chapterId: input.chapterId,
        personId: person,
        userId: user,
        basis: input.basis,
        minutesId: input.minutesId,
        gapAnswerId: input.gapAnswerId,
        startsOn: input.startsOn,
        endsOn: created.endsOn,
        succeededTermId: closedTermId,
      },
    });
    if (user) {
      notifyUsers([user], {
        category: 'chapter',
        title: msg('governanceDb.notifications.officeRecorded.title'),
        body: msg('governanceDb.notifications.officeRecorded.body'),
        link: { to: paths.chapterOffices(), entityType: 'office_term', entityId: id },
        actorId: subject.userId,
      });
    }
  });
  return {
    term: termView(created, true),
    closedTermId,
    projectedRole,
    closedManualRoleIds: closedManual,
  };
}

function seesHistory(subject: Subject, chapterId: ID | null): boolean {
  return maySeeOfficeRecord(subject, chapterId);
}

function replay<T>(subject: Subject, requestId: string | undefined, run: () => T): T {
  if (!requestId) return run();
  const key = `${subject.userId}:${requestId}`;
  if (REQUEST_RESULTS.has(key)) return REQUEST_RESULTS.get(key) as T;
  const result = run();
  REQUEST_RESULTS.set(key, result);
  return result;
}

function reasonText(value: string | null | undefined): string {
  return (value ?? '').trim();
}

function tooShort(field: string): ValidationError {
  return new ValidationError({
    [field]: vmsg('validation.tooShort', { count: DB_LIMITS.MIN_REASON_LENGTH }),
  });
}

function tooLong(field: string): ValidationError {
  return new ValidationError({ [field]: vmsg('validation.tooLong', { count: 500 }) });
}

export function createMockOfficeRepository(): OfficeRepository {
  return {
    listOfficers: (chapterId) =>
      mockCall((): ChapterOfficers => {
        const subject = requireSubject();
        if (!chapterExists(chapterId)) throw new NotFoundError('chapter', chapterId);
        if (!can(subject, 'chapter.read', { chapterId })) {
          throw new ForbiddenError('permission_denied', 'chapter.read');
        }
        const full = seesHistory(subject, chapterId);
        return {
          chapterId,
          canSeeHistory: full,
          slots: CHAPTER_PANEL_OFFICES.map((officeCode) => {
            const term = openTerm(chapterId, officeCode);
            return { officeCode, term: term ? termView(term, full) : null };
          }),
        };
      }),

    listTerms: (query) =>
      mockCall(() => {
        const subject = requireSubject();
        if (query.chapterId !== null && !chapterExists(query.chapterId)) {
          throw new NotFoundError('chapter', query.chapterId);
        }
        if (!can(subject, 'chapter.read', officeTarget(query.chapterId))) {
          throw new ForbiddenError('permission_denied', 'chapter.read');
        }
        const full = seesHistory(subject, query.chapterId);
        const order = (code: OfficeCode) => officeDefinition(code).sortOrder;
        return db
          .find(
            'officeTerms',
            (t) =>
              t.chapterId === query.chapterId &&
              (!query.officeCode || t.officeCode === query.officeCode) &&
              (t.closedOn === null || (!!query.includeEnded && full)),
          )
          .sort(
            (a, b) =>
              order(a.officeCode) - order(b.officeCode) ||
              b.startsOn.localeCompare(a.startsOn) ||
              b.createdAt.localeCompare(a.createdAt),
          )
          .map((t) => termView(t, full));
      }),

    checkRecord: (input) =>
      mockCall((): OfficeCheck => {
        const subject = requireSubject();
        return checkRecordRule(subject, input);
      }),

    recordOffice: (input) =>
      mockCall((): RecordOfficeResult => {
        const subject = requireSubject();
        return replay(subject, input.requestId, () => {
          validateRecordInput(input);
          if (input.basis !== 'minutes' && input.basis !== 'admin') {
            throw new ValidationError(
              { basis: 'validation.invalid' },
              'dbCore.errors.invalidInput',
            );
          }
          if (input.basis === 'minutes' && !input.minutesId) {
            throw new ValidationError(
              { minutesId: 'governanceDb.errors.minutesRequired' },
              'governanceDb.errors.minutesRequired',
            );
          }
          const reason = reasonText(input.reason);
          if (input.basis === 'admin' && reason.length < DB_LIMITS.MIN_REASON_LENGTH) {
            throw tooShort('reason');
          }
          if (reason.length > 500) throw tooLong('reason');
          return recordOfficeCore(subject, {
            chapterId: input.chapterId,
            officeCode: input.officeCode,
            personId: input.personId,
            userId: input.userId,
            startsOn: input.startsOn,
            basis: input.basis,
            minutesId: input.basis === 'minutes' ? (input.minutesId ?? null) : null,
            gapAnswerId: null,
            reason: input.basis === 'admin' ? reason : null,
            viaGap: false,
          });
        });
      }),

    endOffice: (termId, input) =>
      mockCall(() => {
        const subject = requireSubject();
        return replay(subject, input.requestId, () => {
          const note = reasonText(input.note);
          if (!['resigned', 'removed', 'vacated_absence', 'other'].includes(input.reason)) {
            throw new ValidationError(
              { reason: 'validation.invalid' },
              'dbCore.errors.invalidInput',
            );
          }
          if (input.reason === 'other' && note.length < DB_LIMITS.MIN_REASON_LENGTH) {
            throw tooShort('note');
          }
          if (note.length > 500) throw tooLong('note');
          const term = db.get('officeTerms', termId);
          if (
            !term ||
            term.closedOn !== null ||
            !can(subject, 'chapter.read', officeTarget(term.chapterId))
          ) {
            throw new NotFoundError('office_term', termId);
          }
          const office = officeDefinition(term.officeCode);
          // owner 2026-12-28 (20260101940110): a sysadmin or the EO ends an elected chapter office early
          const electedHere = office.elected && term.chapterId !== null;
          const admin = canEndElectedOffice(subject);
          if (
            !can(subject, 'office.record', officeTarget(term.chapterId)) &&
            capacitiesOf(subject, term.chapterId).length === 0 &&
            !(admin && electedHere)
          ) {
            throw new ForbiddenError(
              can(subject, 'office.record') ? 'scope_not_covered' : 'missing_permission',
              'office.record',
            );
          }
          const sysadmin = holdsAtSystem(subject, 'office.record');
          let ok = sysadmin;
          const sysadminOnly =
            office.recordedBy.length === 1 && office.recordedBy[0] === 'sysadmin';
          if (!ok && electedHere && term.chapterId !== null) {
            // the five recorders no longer end an elected office; the Scribe still does from approved minutes
            if (admin) {
              ok = true;
            } else if (
              capacitiesOf(subject, term.chapterId).includes('scribe_from_minutes') &&
              office.recordedBy.includes('scribe_from_minutes')
            ) {
              const decided = minutesDecide(
                input.minutesId,
                term.chapterId,
                term.officeCode,
                term.personId,
                term.userId,
                ['resigned', 'vacated'],
              );
              if (!decided) throw new ForbiddenError('minutes_required', 'office.record');
              ok = true;
            }
          } else if (!ok && term.chapterId !== null && !sysadminOnly) {
            const caps = capacitiesOf(subject, term.chapterId);
            if (
              (caps.includes('chairman') &&
                (office.recordedBy.includes('chairman') || input.reason === 'vacated_absence')) ||
              caps.some(
                (c) =>
                  c !== 'chairman' && c !== 'scribe_from_minutes' && office.recordedBy.includes(c),
              )
            ) {
              ok = true;
            } else if (
              caps.includes('scribe_from_minutes') &&
              office.recordedBy.includes('scribe_from_minutes')
            ) {
              const decided = minutesDecide(
                input.minutesId,
                term.chapterId,
                term.officeCode,
                term.personId,
                term.userId,
                ['resigned', 'vacated'],
              );
              if (!decided) throw new ForbiddenError('minutes_required', 'office.record');
              ok = true;
            }
          }
          if (!ok) throw new ForbiddenError('office_not_recordable', 'office.record');
          if (
            office.grantsRole &&
            !sysadmin &&
            isSelf(subject.userId, term.personId, term.userId)
          ) {
            throw new ForbiddenError('self_action', 'office.record');
          }
          const today = officeToday();
          let closed!: OfficeTermRecord;
          db.transaction(() => {
            const closedOn = [today, addDays(term.startsOn, -1)].sort().at(-1)!;
            closed = db.upsert('officeTerms', {
              ...term,
              closedOn,
              closeReason: input.reason,
              closedBy: subject.userId,
              closeNote: note || null,
            });
            unprojectOffice(closed, subject);
            const user = personUserOf(term.personId, term.userId);
            appendAudit(subject, {
              action: 'office.ended',
              entityType: 'office_term',
              entityId: term.id,
              chapterId:
                term.chapterId ?? (user ? (db.get('members', user)?.chapterId ?? null) : null),
              summary: msg('governanceDb.audit.officeEnded'),
              metadata: {
                termId: term.id,
                officeCode: term.officeCode,
                chapterId: term.chapterId,
                closeReason: input.reason,
                closedOn,
                minutesId: input.minutesId ?? null,
              },
            });
            if (user) {
              notifyUsers([user], {
                category: 'chapter',
                title: msg('governanceDb.notifications.officeEnded.title'),
                body: msg('governanceDb.notifications.officeEnded.body'),
                link: { to: paths.chapterOffices(), entityType: 'office_term', entityId: term.id },
                actorId: subject.userId,
              });
            }
          });
          return termView(closed, true);
        });
      }),

    correctTerm: (termId, input) =>
      mockCall(() => {
        const subject = requireSubject();
        const reason = reasonText(input.reason);
        if (reason.length < DB_LIMITS.MIN_REASON_LENGTH) throw tooShort('reason');
        if (reason.length > 500) throw tooLong('reason');
        if (!input.startsOn && !input.closedOn) {
          throw new ValidationError(
            { startsOn: 'validation.required' },
            'dbCore.errors.invalidInput',
          );
        }
        const term = db.get('officeTerms', termId);
        if (!term) throw new NotFoundError('office_term', termId);
        if (!holdsAtSystem(subject, 'office.record')) {
          throw new ForbiddenError('permission_denied', 'office.record');
        }
        const start = input.startsOn ?? term.startsOn;
        if (input.closedOn && input.closedOn < addDays(start, -1)) {
          throw new ValidationError(
            { closedOn: 'governanceDb.errors.closedBeforeStart' },
            'governanceDb.errors.closedBeforeStart',
          );
        }
        let updated!: OfficeTermRecord;
        db.transaction(() => {
          const closing = !!input.closedOn && term.closedOn === null;
          updated = db.upsert('officeTerms', {
            ...term,
            startsOn: start,
            endsOn: termEnd(start),
            closedOn: input.closedOn ?? term.closedOn,
            closeReason: closing ? 'correction' : term.closeReason,
            closedBy: closing ? subject.userId : term.closedBy,
            closeNote: closing ? reason : term.closeNote,
          });
          if (updated.closedOn) unprojectOffice(updated, subject);
          appendAudit(subject, {
            action: 'office.corrected',
            entityType: 'office_term',
            entityId: term.id,
            chapterId: term.chapterId,
            summary: msg('governanceDb.audit.officeCorrected'),
            metadata: {
              termId: term.id,
              officeCode: term.officeCode,
              startsOn: updated.startsOn,
              endsOn: updated.endsOn,
              closedOn: updated.closedOn,
            },
          });
        });
        return termView(updated, true);
      }),
  };
}
