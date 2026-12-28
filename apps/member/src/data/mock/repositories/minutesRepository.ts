import { can } from '@/auth/policy';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@/data/errors';
import type { MinutesRepository } from '@/data/repositories';
import {
  appendAudit,
  db,
  mockCall,
  requireSubject,
  type MinutesAttendanceRecord,
  type MinutesRecord,
} from '@/data/store';
import type { ID, Subject } from '@/domain';
import { DB_LIMITS } from '@/domain/limits';
import { isOfficeCode, officeDefinition } from '@/domain/offices';
import {
  BALLOT_READINGS,
  BALLOT_RESULTS,
  MINUTES_ATTENDANCE_STATUSES,
  MINUTES_DECISION_KINDS,
  MINUTES_GROUPS,
  type AbsenceFlag,
  type ApproveMinutesResult,
  type MinutesDifference,
  type MinutesInput,
  type MinutesSummary,
} from '@/domain/types/minutes';
import { vmsg } from '@/i18n/validation';
import { clock } from '@/lib/clock';
import { createId } from '@/lib/ids';
import { paths } from '@/lib/routes';

import { msg } from '../helpers';
import { holdsAtSystem, isGovernanceAdmin, personUserOf } from '../services/governance';
import {
  absenceStreaks,
  ballotChapterReader,
  chapterChairmen,
  chapterMcUsers,
  mayApproveMinutes,
  mayDraftMinutes,
  minutesJson,
  minutesVisible,
  readsBallot,
} from '../services/minutes';
import { notifyUsers } from '../services/notify';

/**
 * Mock `MinutesRepository` (M2e.3, M2e.4): the twin of `list_minutes`, `get_minutes`,
 * `save_minutes`, `submit_minutes`, `return_minutes`, `approve_minutes`, `reopen_minutes`,
 * `approve_excuse` and `office_absence_flags` (band 94), in the SQL order: identity, validation,
 * load, authorise, write, audit, notify.
 */

const AGENDA_KEY = /^[A-Za-z][A-Za-z0-9]{0,39}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

function chapterExists(chapterId: ID): boolean {
  const chapter = db.get('chapters', chapterId);
  return !!chapter && (chapter.kind ?? 'chapter') === 'chapter';
}

function invalid(field = 'minutes'): ValidationError {
  return new ValidationError({ [field]: 'validation.invalid' }, 'dbCore.errors.invalidInput');
}

/** `internal.minutes_agenda_ok`. */
export function agendaOk(agenda: unknown): boolean {
  if (agenda === null || agenda === undefined) return true;
  if (typeof agenda !== 'object' || Array.isArray(agenda)) return false;
  const entries = Object.entries(agenda as Record<string, unknown>);
  return (
    entries.length <= 40 &&
    entries.every(
      ([key, value]) =>
        AGENDA_KEY.test(key) &&
        (value === null ||
          typeof value === 'boolean' ||
          typeof value === 'number' ||
          (typeof value === 'string' && value.length <= 2000)),
    )
  );
}

function load(subject: Subject, minutesId: ID): MinutesRecord {
  const m = db.get('minutes', minutesId);
  if (!m || !minutesVisible(subject, m)) throw new NotFoundError('minutes', minutesId);
  return m;
}

type MinutesAction =
  | 'minutes.drafted'
  | 'minutes.updated'
  | 'minutes.submitted'
  | 'minutes.returned'
  | 'minutes.approved'
  | 'minutes.reopened';

function audit(
  subject: Subject,
  action: MinutesAction,
  m: MinutesRecord,
  summaryKey: string,
  extra: Record<string, unknown> = {},
) {
  appendAudit(subject, {
    action,
    entityType: 'minutes',
    entityId: m.id,
    chapterId: m.chapterId,
    summary: msg(summaryKey),
    metadata: { minutesId: m.id, ...extra },
  });
}

function link(m: MinutesRecord) {
  return { to: paths.minutesDetail(m.id), entityType: 'minutes' as const, entityId: m.id };
}

function noteOf(value: string | null | undefined, field: string, max = 500): string {
  const text = (value ?? '').trim();
  if (text.length < DB_LIMITS.MIN_REASON_LENGTH) {
    throw new ValidationError(
      { [field]: vmsg('validation.tooShort', { count: DB_LIMITS.MIN_REASON_LENGTH }) },
      'validation.tooShort',
    );
  }
  if (text.length > max) {
    throw new ValidationError(
      { [field]: vmsg('validation.tooLong', { count: max }) },
      'validation.tooLong',
    );
  }
  return text;
}

function optionalTime(value: string | null | undefined): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (!TIME.test(value)) throw invalid();
  return value;
}

function optionalCents(value: number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (!Number.isInteger(value)) throw invalid();
  return value;
}

/** `internal.minutes_write_children`: validates and builds the child rows. */
function children(input: MinutesInput) {
  const stations = (input.stations ?? []).map((s) => {
    if (!isOfficeCode(s.officeCode) || officeDefinition(s.officeCode).level !== 'chapter') {
      throw invalid('stations');
    }
    return { officeCode: s.officeCode, personId: s.personId ?? null, userId: s.userId ?? null };
  });
  const attendance = (input.attendance ?? []).map((a): MinutesAttendanceRecord => {
    if (!MINUTES_GROUPS.includes(a.group) || !MINUTES_ATTENDANCE_STATUSES.includes(a.status)) {
      throw invalid('attendance');
    }
    const visitorName = a.visitor?.name.trim() || null;
    const personId = a.personId ?? null;
    const userId = a.userId ?? null;
    // Exactly one of a person or a visitor name (the table's check).
    if ((visitorName === null) === (personId === null && userId === null)) throw invalid();
    if (visitorName && visitorName.length > 120) throw invalid();
    return {
      id: createId('mat'),
      personId,
      userId,
      visitorName,
      visitorChapter: a.visitor?.chapter?.trim() || null,
      group: a.group,
      jurisdiction: a.jurisdiction?.trim() || null,
      status: a.status,
      excuseApprovedBy: null,
      excuseNote: null,
    };
  });
  const decisions = (input.decisions ?? []).map((d) => {
    if (
      !isOfficeCode(d.officeCode) ||
      !MINUTES_DECISION_KINDS.includes(d.kind) ||
      (!d.personId && !d.userId)
    ) {
      throw invalid();
    }
    return {
      id: createId('mdec'),
      officeCode: d.officeCode,
      personId: d.personId ?? null,
      userId: d.userId ?? null,
      kind: d.kind,
    };
  });
  const ballot = (input.ballot ?? []).map((b) => {
    const candidateName = b.candidateName.trim();
    if (
      candidateName.length < 1 ||
      candidateName.length > 120 ||
      !BALLOT_READINGS.includes(b.reading) ||
      (b.result !== null && !BALLOT_RESULTS.includes(b.result))
    ) {
      throw invalid();
    }
    return { id: createId('mbal'), candidateName, reading: b.reading, result: b.result };
  });
  return { stations, attendance, decisions, ballot };
}

/** `internal.minutes_may_approve` for another user (the notification recipients). */
function approverOk(userId: ID, m: Pick<MinutesRecord, 'chapterId' | 'draftedBy'>): boolean {
  if (userId === m.draftedBy) return false;
  const roles = db.find('roleAssignments', (ra) => ra.userId === userId && ra.endedAt === null);
  const at = (role: string) =>
    roles.some(
      (ra) =>
        ra.role === role &&
        (ra.scope.level === 'chapter' || ra.scope.level === 'multi_chapter') &&
        (ra.scope.chapterIds ?? []).includes(m.chapterId),
    );
  if (at('ch_mc')) return true;
  const mc = chapterMcUsers(m.chapterId);
  return at('ch_chairman') && (mc.length === 0 || mc.includes(m.draftedBy));
}

/** `internal.office_absence_check`: a run that has just reached three notifies the Chairmen once. */
function absenceCheck(subject: Subject, m: MinutesRecord): void {
  for (const streak of absenceStreaks(m.chapterId)) {
    if (streak.count !== 3 || streak.minutesIds[0] !== m.id) continue;
    notifyUsers(chapterChairmen(m.chapterId), {
      category: 'chapter',
      title: msg('governanceDb.notifications.officerAbsences.title'),
      body: msg('governanceDb.notifications.officerAbsences.body', { count: streak.count }),
      link: {
        to: paths.chapterOffices({ office: streak.officeCode }),
        entityType: 'office_term',
        entityId: streak.termId,
      },
      actorId: subject.userId,
    });
    appendAudit(subject, {
      action: 'office.vacancy_flagged',
      entityType: 'office_term',
      entityId: streak.termId,
      chapterId: m.chapterId,
      summary: msg('governanceDb.audit.vacancyFlagged'),
      metadata: {
        termId: streak.termId,
        officeCode: streak.officeCode,
        count: streak.count,
        minutesIds: streak.minutesIds,
      },
    });
  }
}

function summaryOf(m: MinutesRecord): MinutesSummary {
  return {
    id: m.id,
    chapterId: m.chapterId,
    number: m.number,
    year: m.year,
    meetingDate: m.meetingDate,
    status: m.status,
    submittedAt: m.submittedAt,
    approvedAt: m.approvedAt,
    ballotCounts: minutesJson(m, false).ballotCounts,
  };
}

export function createMockMinutesRepository(): MinutesRepository {
  return {
    list: (query) =>
      mockCall((): MinutesSummary[] => {
        const subject = requireSubject();
        if (query.status && !['draft', 'submitted', 'approved'].includes(query.status)) {
          throw invalid('status');
        }
        const national = can(subject, 'minutes.read', { chapterId: null, level: 'national' });
        const home = db.get('members', subject.userId)?.chapterId ?? null;
        const chapterId = query.chapterId ?? null;
        if (chapterId !== null && !can(subject, 'minutes.read', { chapterId })) {
          throw new ForbiddenError('permission_denied', 'minutes.read');
        }
        return db
          .find(
            'minutes',
            (m) =>
              (chapterId !== null ? m.chapterId === chapterId : national || m.chapterId === home) &&
              (!query.status || m.status === query.status) &&
              minutesVisible(subject, m),
          )
          .sort((a, b) => b.meetingDate.localeCompare(a.meetingDate) || b.number - a.number)
          .map(summaryOf);
      }),

    get: (minutesId) =>
      mockCall(() => {
        const subject = requireSubject();
        const m = load(subject, minutesId);
        const ballot = readsBallot(subject, m.chapterId);
        if (ballot && !ballotChapterReader(subject, m.chapterId) && m.ballot.length > 0) {
          appendAudit(subject, {
            action: 'minutes.ballot_viewed',
            entityType: 'minutes',
            entityId: m.id,
            chapterId: m.chapterId,
            summary: msg('governanceDb.audit.ballotViewed'),
            metadata: { minutesId: m.id },
          });
        }
        return minutesJson(m, ballot);
      }),

    save: (minutesId, chapterId, input) =>
      mockCall(() => {
        const subject = requireSubject();
        // 1 validate
        if (!input || typeof input !== 'object') throw invalid();
        if (!input.meetingDate || !DATE.test(input.meetingDate)) {
          throw new ValidationError({ meetingDate: 'validation.required' }, 'validation.required');
        }
        if ((input.place ?? '').length > 200) {
          throw new ValidationError(
            { place: vmsg('validation.tooLong', { count: 200 }) },
            'validation.tooLong',
          );
        }
        if (!agendaOk(input.agenda)) {
          throw new ValidationError(
            { agenda: 'governanceDb.errors.agenda' },
            'governanceDb.errors.agenda',
          );
        }
        const year = input.year ?? Number(input.meetingDate.slice(0, 4));
        // 2 load
        let existing: MinutesRecord | null = null;
        let chapter = chapterId;
        if (minutesId === null) {
          if (!chapterId || !chapterExists(chapterId)) {
            throw new NotFoundError('chapter', chapterId);
          }
        } else {
          existing = load(subject, minutesId);
          chapter = existing.chapterId;
        }
        // 3 authorise
        if (!mayDraftMinutes(subject, chapter)) {
          throw new ForbiddenError('permission_denied', 'minutes.draft');
        }
        if (existing && existing.status !== 'draft') {
          throw new ConflictError('governanceDb.errors.notEditable');
        }
        if (input.eventId) {
          const event = db.get('events', input.eventId);
          if (!event || event.chapterId !== chapter || event.category !== 'meeting') {
            throw new ValidationError(
              { eventId: 'governanceDb.errors.event' },
              'governanceDb.errors.event',
            );
          }
        }
        const number =
          input.number ??
          (existing && existing.year === year
            ? existing.number
            : Math.max(
                0,
                ...db
                  .find('minutes', (m) => m.chapterId === chapter && m.year === year)
                  .map((m) => m.number),
              ) + 1);
        if (
          db.find(
            'minutes',
            (m) =>
              m.chapterId === chapter &&
              m.year === year &&
              m.number === number &&
              m.id !== existing?.id,
          ).length > 0
        ) {
          throw new ConflictError('governanceDb.errors.duplicateMinutes');
        }
        const rows = children(input);
        const now = clock.nowIso();
        const record: MinutesRecord = {
          id: existing?.id ?? createId('min'),
          chapterId: chapter,
          number,
          year,
          meetingDate: input.meetingDate,
          place: (input.place ?? '').trim(),
          eventId: input.eventId ?? null,
          openedInitiatoryAt: optionalTime(input.openedInitiatoryAt),
          openedDemolayAt: optionalTime(input.openedDemolayAt),
          closedAt: optionalTime(input.closedAt),
          visitorsWelcomedBy: input.visitorsWelcomedBy?.trim() || null,
          agenda: { ...(input.agenda ?? {}) },
          money: {
            currency: 'EUR',
            openingBalanceCents: optionalCents(input.money?.openingBalanceCents),
            receivedCents: optionalCents(input.money?.receivedCents),
            spentCents: optionalCents(input.money?.spentCents),
            balanceCents: optionalCents(input.money?.balanceCents),
            balanceOn: input.money?.balanceOn ?? null,
            balanceDiffers: input.money?.balanceDiffers ?? false,
          },
          status: 'draft',
          draftedBy: existing?.draftedBy ?? subject.userId,
          submittedAt: null,
          approvedBy: null,
          approvedAt: null,
          returnNote: existing?.returnNote ?? null,
          resourceId: existing?.resourceId ?? null,
          ...rows,
          createdAt: existing?.createdAt ?? now,
          updatedAt: now,
        };
        db.upsert('minutes', record);
        audit(
          subject,
          existing ? 'minutes.updated' : 'minutes.drafted',
          record,
          existing ? 'governanceDb.audit.minutesUpdated' : 'governanceDb.audit.minutesDrafted',
          { number: record.number, year: record.year },
        );
        return minutesJson(record, readsBallot(subject, record.chapterId));
      }),

    submit: (minutesId) =>
      mockCall(() => {
        const subject = requireSubject();
        const m = load(subject, minutesId);
        if (!mayDraftMinutes(subject, m.chapterId)) {
          throw new ForbiddenError('permission_denied', 'minutes.draft');
        }
        if (m.status !== 'draft') throw new ConflictError('governanceDb.errors.invalidTransition');
        const missing: Record<string, string> = {};
        if (m.place.trim() === '') missing.place = 'validation.required';
        if (!m.openedDemolayAt) missing.openedDemolayAt = 'validation.required';
        if (!m.closedAt) missing.closedAt = 'validation.required';
        if (m.attendance.length === 0) missing.attendance = 'validation.required';
        const money = m.money;
        if (
          !money.balanceDiffers &&
          money.openingBalanceCents !== null &&
          money.receivedCents !== null &&
          money.spentCents !== null &&
          money.balanceCents !== null &&
          money.balanceCents !== money.openingBalanceCents + money.receivedCents - money.spentCents
        ) {
          missing.balanceCents = 'governanceDb.errors.balanceMismatch';
        }
        if (Object.keys(missing).length > 0) {
          throw new ValidationError(missing, 'governanceDb.errors.incomplete');
        }
        const now = clock.nowIso();
        const next = db.upsert('minutes', {
          ...m,
          status: 'submitted',
          submittedAt: now,
          returnNote: null,
          updatedAt: now,
        });
        audit(subject, 'minutes.submitted', next, 'governanceDb.audit.minutesSubmitted');
        const approvers = [
          ...new Set([...chapterMcUsers(m.chapterId), ...chapterChairmen(m.chapterId)]),
        ].filter((u) => approverOk(u, next));
        notifyUsers(approvers, {
          category: 'approvals',
          title: msg('governanceDb.notifications.minutesSubmitted.title'),
          body: msg('governanceDb.notifications.minutesSubmitted.body'),
          link: link(next),
          actorId: subject.userId,
        });
        return minutesJson(next, false);
      }),

    returnToDraft: (minutesId, note) =>
      mockCall(() => {
        const subject = requireSubject();
        const text = noteOf(note, 'note');
        const m = load(subject, minutesId);
        const denied = mayApproveMinutes(subject, m);
        if (denied) throw new ForbiddenError(denied, 'minutes.approve');
        if (m.status !== 'submitted') {
          throw new ConflictError('governanceDb.errors.invalidTransition');
        }
        const next = db.upsert('minutes', {
          ...m,
          status: 'draft',
          returnNote: text,
          submittedAt: null,
          updatedAt: clock.nowIso(),
        });
        audit(subject, 'minutes.returned', next, 'governanceDb.audit.minutesReturned');
        notifyUsers([next.draftedBy], {
          category: 'approvals',
          title: msg('governanceDb.notifications.minutesReturned.title'),
          body: msg('governanceDb.notifications.minutesReturned.body'),
          link: link(next),
          actorId: subject.userId,
        });
        return minutesJson(next, false);
      }),

    approve: (minutesId) =>
      mockCall((): ApproveMinutesResult => {
        const subject = requireSubject();
        const m = load(subject, minutesId);
        const denied = mayApproveMinutes(subject, m);
        if (denied) throw new ForbiddenError(denied, 'minutes.approve');
        if (m.status !== 'submitted') {
          throw new ConflictError('governanceDb.errors.invalidTransition');
        }
        const now = clock.nowIso();
        let mirrored = 0;
        const differences: MinutesDifference[] = [];
        let next!: MinutesRecord;
        db.transaction(() => {
          next = db.upsert('minutes', {
            ...m,
            status: 'approved',
            approvedBy: subject.userId,
            approvedAt: now,
            updatedAt: now,
          });
          audit(subject, 'minutes.approved', next, 'governanceDb.audit.minutesApproved');
          const eventId = next.eventId;
          if (eventId) {
            const seen = new Set<ID>();
            for (const row of next.attendance) {
              const user = personUserOf(row.personId, row.userId);
              if (!user || seen.has(user) || !db.get('members', user)) continue;
              seen.add(user);
              const sheet = db.find(
                'attendance',
                (a) => a.eventId === eventId && a.userId === user,
              )[0];
              if (sheet) {
                if (sheet.status !== row.status) {
                  differences.push({ userId: user, sheet: sheet.status, minutes: row.status });
                }
                continue;
              }
              db.upsert('attendance', {
                id: createId('att'),
                eventId,
                userId: user,
                status: row.status,
                recordedBy: subject.userId,
                recordedAt: now,
              });
              mirrored += 1;
            }
            if (mirrored > 0) {
              appendAudit(subject, {
                action: 'attendance.recorded',
                entityType: 'event',
                entityId: eventId,
                chapterId: next.chapterId,
                summary: msg('governanceDb.audit.attendanceMirrored'),
                metadata: { eventId, minutesId: next.id, count: mirrored },
              });
            }
          }
          absenceCheck(subject, next);
          notifyUsers([next.draftedBy], {
            category: 'approvals',
            title: msg('governanceDb.notifications.minutesApproved.title'),
            body: msg('governanceDb.notifications.minutesApproved.body'),
            link: link(next),
            actorId: subject.userId,
          });
        });
        return { minutes: minutesJson(next, false), mirrored, differences };
      }),

    reopen: (minutesId, reason) =>
      mockCall(() => {
        const subject = requireSubject();
        noteOf(reason, 'reason');
        const m = db.get('minutes', minutesId);
        if (!m) throw new NotFoundError('minutes', minutesId);
        if (!holdsAtSystem(subject, 'minutes.approve')) {
          throw new ForbiddenError('permission_denied', 'minutes.approve');
        }
        if (m.status !== 'approved') {
          throw new ConflictError('governanceDb.errors.invalidTransition');
        }
        const next = db.upsert('minutes', {
          ...m,
          status: 'submitted',
          approvedBy: null,
          approvedAt: null,
          updatedAt: clock.nowIso(),
        });
        audit(subject, 'minutes.reopened', next, 'governanceDb.audit.minutesReopened');
        return minutesJson(next, false);
      }),

    approveExcuse: (attendanceId, note) =>
      mockCall(() => {
        const subject = requireSubject();
        const text = (note ?? '').trim() || null;
        if (text && text.length > 200) {
          throw new ValidationError(
            { note: vmsg('validation.tooLong', { count: 200 }) },
            'validation.tooLong',
          );
        }
        const m = db.find('minutes', (x) => x.attendance.some((a) => a.id === attendanceId))[0];
        if (!m || !minutesVisible(subject, m)) {
          throw new NotFoundError('minutes', attendanceId);
        }
        const row = m.attendance.find((a) => a.id === attendanceId)!;
        const chairman = subject.roles.some(
          (r) =>
            r.role === 'ch_chairman' &&
            (r.scope.level === 'chapter' || r.scope.level === 'multi_chapter') &&
            (r.scope.chapterIds ?? []).includes(m.chapterId),
        );
        if (!(chairman || holdsAtSystem(subject, 'office.record'))) {
          throw new ForbiddenError('permission_denied', 'office.record');
        }
        if (m.status !== 'approved' || row.status === 'present' || row.visitorName !== null) {
          throw new ConflictError('governanceDb.errors.invalidTransition');
        }
        const next = db.upsert('minutes', {
          ...m,
          attendance: m.attendance.map((a) =>
            a.id === attendanceId
              ? { ...a, excuseApprovedBy: subject.userId, excuseNote: text }
              : a,
          ),
        });
        audit(subject, 'minutes.updated', next, 'governanceDb.audit.excuseApproved', {
          attendanceId,
        });
        return minutesJson(next, readsBallot(subject, next.chapterId));
      }),

    absenceFlags: (chapterId) =>
      mockCall((): AbsenceFlag[] => {
        const subject = requireSubject();
        if (!chapterExists(chapterId)) throw new NotFoundError('chapter', chapterId);
        if (!(can(subject, 'office.record', { chapterId }) || isGovernanceAdmin(subject))) {
          throw new ForbiddenError('permission_denied', 'office.record');
        }
        return absenceStreaks(chapterId)
          .filter((s) => s.count >= 3)
          .map(({ termId, officeCode, count, minutesIds }) => ({
            termId,
            officeCode,
            count,
            minutesIds,
          }));
      }),
  };
}
