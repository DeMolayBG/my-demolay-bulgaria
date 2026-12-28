import { can, effectivePermissions } from '@/auth/policy';
import { db, type MinutesRecord } from '@/data/store';
import type { ID, Subject } from '@/domain';
import type { Role } from '@/domain/types/access';
import type { AbsenceFlag, Minutes } from '@/domain/types/minutes';

import {
  holdsAtSystem,
  holdsTerm,
  isGovernanceAdmin,
  personJson,
  personRecordOf,
  personUserOf,
} from './governance';

/**
 * Mock twins of the band-94 minutes helpers (`20260101940060_governance_minutes_rpcs.sql`):
 * drafting and approval rights, visibility, the JSON shape and the 317.9 streaks.
 */

function rolesAt(subject: Subject, role: Role, chapterId: ID): boolean {
  if (subject.accountStatus !== 'active') return false;
  return subject.roles.some(
    (r) =>
      r.role === role &&
      (r.scope.level === 'chapter' || r.scope.level === 'multi_chapter') &&
      (r.scope.chapterIds ?? []).includes(chapterId),
  );
}

function openRoleUsers(role: Role, chapterId: ID): ID[] {
  return db
    .find(
      'roleAssignments',
      (ra) =>
        ra.role === role &&
        ra.endedAt === null &&
        (ra.scope.level === 'chapter' || ra.scope.level === 'multi_chapter') &&
        (ra.scope.chapterIds ?? []).includes(chapterId),
    )
    .map((ra) => ra.userId)
    .filter((id) => db.get('users', id)?.status === 'active');
}

/** `internal.chapter_has_scribe`: an open scribe term or an open `ch_sec` role of any source. */
export function chapterHasScribe(chapterId: ID): boolean {
  return (
    db.find(
      'officeTerms',
      (t) => t.chapterId === chapterId && t.officeCode === 'scribe' && t.closedOn === null,
    ).length > 0 || openRoleUsers('ch_sec', chapterId).length > 0
  );
}

/** `internal.minutes_may_draft` (owner answer 2 of 2026-12-24). */
export function mayDraftMinutes(subject: Subject, chapterId: ID): boolean {
  return (
    holdsAtSystem(subject, 'minutes.draft') ||
    can(subject, 'minutes.draft', { chapterId }) ||
    (!chapterHasScribe(chapterId) && holdsTerm(subject.userId, chapterId, ['mc', 'sc', 'jc']))
  );
}

/** `internal.chapter_mc_users`: the MC seat by term or by role. */
export function chapterMcUsers(chapterId: ID): ID[] {
  const byTerm = db
    .find(
      'officeTerms',
      (t) => t.chapterId === chapterId && t.officeCode === 'mc' && t.closedOn === null,
    )
    .map((t) => personUserOf(t.personId, t.userId))
    .filter((id): id is ID => id !== null);
  return [...new Set([...byTerm, ...openRoleUsers('ch_mc', chapterId)])].sort();
}

/** `internal.minutes_may_approve`: null when allowed, else the refusal reason. */
export function mayApproveMinutes(
  subject: Subject,
  m: Pick<MinutesRecord, 'chapterId' | 'draftedBy'>,
): 'permission_denied' | 'self_action' | null {
  if (!can(subject, 'minutes.approve', { chapterId: m.chapterId })) return 'permission_denied';
  if (subject.userId === m.draftedBy) return 'self_action';
  if (holdsAtSystem(subject, 'minutes.approve')) return null;
  if (rolesAt(subject, 'ch_mc', m.chapterId)) return null;
  const mc = chapterMcUsers(m.chapterId);
  if (
    rolesAt(subject, 'ch_chairman', m.chapterId) &&
    (mc.length === 0 || mc.includes(m.draftedBy))
  ) {
    return null;
  }
  return 'permission_denied';
}

/** `internal.minutes_visible`. */
export function minutesVisible(subject: Subject, m: MinutesRecord): boolean {
  if (m.status === 'approved') return can(subject, 'minutes.read', { chapterId: m.chapterId });
  return (
    subject.userId === m.draftedBy ||
    mayDraftMinutes(subject, m.chapterId) ||
    mayApproveMinutes(subject, m) === null ||
    can(subject, 'office.record', { chapterId: m.chapterId })
  );
}

/** `internal.minutes_ballot_chapter_reader`: the ballot through a chapter-level grant. */
export function ballotChapterReader(subject: Subject, chapterId: ID): boolean {
  return effectivePermissions(subject).some(
    (g) =>
      g.permission === 'minutes.ballot.read' &&
      (g.scope.level === 'chapter' || g.scope.level === 'multi_chapter') &&
      (g.scope.chapterIds ?? []).includes(chapterId),
  );
}

export function readsBallot(subject: Subject, chapterId: ID): boolean {
  return can(subject, 'minutes.ballot.read', { chapterId });
}

function counts(m: MinutesRecord) {
  const of = (result: string) => m.ballot.filter((b) => b.result === result).length;
  return { elected: of('elected'), deferred: of('deferred'), rejected: of('rejected') };
}

/** `internal.minutes_json`. */
export function minutesJson(m: MinutesRecord, ballot: boolean): Minutes {
  return {
    id: m.id,
    chapterId: m.chapterId,
    number: m.number,
    year: m.year,
    meetingDate: m.meetingDate,
    place: m.place,
    eventId: m.eventId,
    openedInitiatoryAt: m.openedInitiatoryAt,
    openedDemolayAt: m.openedDemolayAt,
    closedAt: m.closedAt,
    visitorsWelcomedBy: m.visitorsWelcomedBy,
    agenda: { ...m.agenda },
    money: { ...m.money },
    ballotCounts: counts(m),
    ballot: ballot
      ? [...m.ballot]
          .sort(
            (a, b) =>
              a.reading.localeCompare(b.reading) ||
              a.candidateName.localeCompare(b.candidateName) ||
              a.id.localeCompare(b.id),
          )
          .map((b) => ({
            id: b.id,
            candidateName: b.candidateName,
            reading: b.reading,
            result: b.result,
          }))
      : null,
    status: m.status,
    draftedBy: personJson(null, m.draftedBy),
    submittedAt: m.submittedAt,
    approvedBy: m.approvedBy ? personJson(null, m.approvedBy) : null,
    approvedAt: m.approvedAt,
    returnNote: m.returnNote,
    resourceId: m.resourceId,
    stations: m.stations.map((s) => ({
      officeCode: s.officeCode,
      person: personJson(s.personId, s.userId),
    })),
    attendance: m.attendance.map((a) => ({
      id: a.id,
      group: a.group,
      person: personJson(a.personId, a.userId),
      visitor: a.visitorName ? { name: a.visitorName, chapter: a.visitorChapter } : null,
      jurisdiction: a.jurisdiction,
      status: a.status,
      excuseApproved: a.excuseApprovedBy !== null,
    })),
    decisions: m.decisions.map((d) => ({
      id: d.id,
      officeCode: d.officeCode,
      person: personJson(d.personId, d.userId),
      kind: d.kind,
    })),
  };
}

export interface AbsenceStreak extends AbsenceFlag {
  personId: ID | null;
  userId: ID | null;
}

/** `internal.office_absence_streaks`: newest approved meetings first, from the term's start. */
export function absenceStreaks(chapterId: ID): AbsenceStreak[] {
  const approved = db
    .find('minutes', (m) => m.chapterId === chapterId && m.status === 'approved')
    .sort((a, b) => b.meetingDate.localeCompare(a.meetingDate) || b.number - a.number);
  return db
    .find('officeTerms', (t) => t.chapterId === chapterId && t.closedOn === null)
    .sort((a, b) => a.officeCode.localeCompare(b.officeCode))
    .map((t) => {
      const userId = personUserOf(t.personId, t.userId);
      const personId = personRecordOf(t.personId, t.userId);
      const minutesIds: ID[] = [];
      for (const m of approved.filter((x) => x.meetingDate >= t.startsOn)) {
        const row = m.attendance.find(
          (a) =>
            (personId !== null && a.personId === personId) ||
            (userId !== null && a.userId === userId),
        );
        if (!row || row.status === 'present' || row.excuseApprovedBy !== null) break;
        minutesIds.push(m.id);
      }
      return {
        termId: t.id,
        officeCode: t.officeCode,
        count: minutesIds.length,
        minutesIds,
        personId,
        userId,
      };
    });
}

/** Who may read the flags: recorders of the chapter and the governance admins. */
export function readsFlags(subject: Subject, chapterId: ID): boolean {
  return can(subject, 'office.record', { chapterId }) || isGovernanceAdmin(subject);
}

export { chapterChairmen } from './governance';
