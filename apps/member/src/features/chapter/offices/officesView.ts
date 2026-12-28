import { can, effectivePermissions } from '@/auth';
import type { ID, Subject } from '@/domain';
import {
  OFFICE_ACCESS,
  canRecordOffice,
  capacitiesFromRoles,
  officeDefinition,
  type OfficeRecordSubject,
} from '@/domain/offices';
import type { Role } from '@/domain/types/access';
import type { AbsenceFlag, Minutes, MinutesSummary } from '@/domain/types/minutes';
import type {
  ChapterOfficers,
  OfficeCheck,
  OfficeCode,
  OfficeHolder,
  OfficeTermState,
} from '@/domain/types/offices';

/**
 * View helpers of the Offices panel (M2e.2). The recorder rule here is the client copy, for
 * display only: `record_office` and `end_office` re-check it.
 */

export type SlotState = OfficeTermState | 'vacant';

function target(chapterId: ID | null) {
  return chapterId === null ? { chapterId: null, level: 'national' as const } : { chapterId };
}

/** The subject as the recorder rule sees it, for one chapter (null: the national office). */
export function recordSubjectOf(
  subject: Subject | null,
  chapterId: ID | null,
): OfficeRecordSubject {
  if (!subject) {
    return {
      userId: '',
      canRecordHere: false,
      canRecordAnywhere: false,
      isSysadmin: false,
      capacities: [],
    };
  }
  const roles: Role[] =
    chapterId === null || subject.accountStatus !== 'active'
      ? []
      : subject.roles
          .filter(
            (r) =>
              (r.scope.level === 'chapter' || r.scope.level === 'multi_chapter') &&
              (r.scope.chapterIds ?? []).includes(chapterId),
          )
          .map((r) => r.role);
  return {
    userId: subject.userId,
    canRecordHere: can(subject, 'office.record', target(chapterId)),
    canRecordAnywhere: can(subject, 'office.record'),
    isSysadmin: effectivePermissions(subject).some(
      (g) => g.permission === 'office.record' && g.scope.level === 'system',
    ),
    capacities: capacitiesFromRoles(roles),
  };
}

/**
 * May the subject open the record form for this office? The rule with a matching minutes assumed
 * and no person chosen yet: the form then checks the minutes and the person.
 */
export function mayRecord(who: OfficeRecordSubject, officeCode: OfficeCode, chapterId: ID | null) {
  return canRecordOffice(who, {
    officeCode,
    chapterId,
    isSelf: false,
    basis: who.isSysadmin ? 'admin' : 'minutes',
    minutesDecide: () => true,
  }).allowed;
}

/** The decision kinds the subject's capacities may record this office from (rule 1). */
export function decisionKindsFor(
  who: OfficeRecordSubject,
  officeCode: OfficeCode,
): Array<'elected' | 'appointed'> {
  const office = officeDefinition(officeCode);
  const kinds: Array<'elected' | 'appointed'> = [];
  if (
    who.capacities.includes('scribe_from_minutes') &&
    office.recordedBy.includes('scribe_from_minutes')
  ) {
    kinds.push('elected');
  }
  if (
    (who.capacities.includes('mc') && office.recordedBy.includes('mc')) ||
    (who.capacities.includes('chairman') && office.recordedBy.includes('chairman'))
  ) {
    kinds.push('appointed');
  }
  return kinds;
}

/**
 * May the subject end this office (`end_office`)? The sysadmin any; the Chairman the offices he
 * records, the MC his appointees; the Scribe an elected office (from minutes).
 */
export function mayEnd(who: OfficeRecordSubject, officeCode: OfficeCode): boolean {
  if (!who.canRecordHere) return false;
  if (who.isSysadmin) return true;
  const office = officeDefinition(officeCode);
  if (office.recordedBy.length === 1 && office.recordedBy[0] === 'sysadmin') return false;
  return who.capacities.some((c) => office.recordedBy.includes(c));
}

/** Approving an excuse (317.9): the chapter's Chairman or the sysadmin. */
export function mayApproveExcuse(who: OfficeRecordSubject): boolean {
  return who.isSysadmin || who.capacities.includes('chairman');
}

export function givesAccess(officeCode: OfficeCode): boolean {
  return OFFICE_ACCESS.includes(officeCode);
}

export function slotState(slot: ChapterOfficers['slots'][number]): SlotState {
  return slot.term ? slot.term.state : 'vacant';
}

/** Filled offices for the live count. */
export function filledCount(officers: ChapterOfficers): { count: number; total: number } {
  return {
    count: officers.slots.filter((s) => s.term !== null).length,
    total: officers.slots.length,
  };
}

/** The open flag of a term, if any. */
export function flagOf(flags: readonly AbsenceFlag[] | undefined, termId: ID | undefined) {
  if (!flags || !termId) return undefined;
  return flags.find((f) => f.termId === termId);
}

export function sameHolder(
  a: Pick<OfficeHolder, 'personId' | 'userId'> | null | undefined,
  b: Pick<OfficeHolder, 'personId' | 'userId'> | null | undefined,
): boolean {
  if (!a || !b) return false;
  return (
    (a.personId !== null && a.personId === b.personId) ||
    (a.userId !== null && a.userId === b.userId)
  );
}

/** A person choice in the record form: `p:<personId>`, `u:<userId>` or both `p:…|u:…`. */
export function personKey(person: Pick<OfficeHolder, 'personId' | 'userId'>): string {
  return [
    person.personId ? `p:${person.personId}` : null,
    person.userId ? `u:${person.userId}` : null,
  ]
    .filter(Boolean)
    .join('|');
}

export function parsePersonKey(key: string): { personId: ID | null; userId: ID | null } {
  let personId: ID | null = null;
  let userId: ID | null = null;
  for (const part of key.split('|')) {
    if (part.startsWith('p:')) personId = part.slice(2);
    if (part.startsWith('u:')) userId = part.slice(2);
  }
  return { personId, userId };
}

/** The decisions of minutes the subject may record this office from. */
export function recordableDecisions(
  minutes: Minutes | undefined,
  officeCode: OfficeCode,
  kinds: readonly string[],
) {
  if (!minutes || minutes.status !== 'approved') return [];
  return minutes.decisions.filter(
    (d) => d.officeCode === officeCode && kinds.includes(d.kind) && d.person !== null,
  );
}

/** Approved minutes of the chapter, newest first. */
export function approvedMinutes(list: readonly MinutesSummary[] | undefined): MinutesSummary[] {
  return (list ?? []).filter((m) => m.status === 'approved');
}

/** Is the person on the form the actor (the self rule, display only)? */
export function isSelfChoice(
  who: OfficeRecordSubject,
  person: { personId: ID | null; userId: ID | null },
): boolean {
  return who.userId !== '' && person.userId === who.userId;
}

/** The live line under the record form. */
export function checkLine(check: OfficeCheck | undefined): string | null {
  if (!check) return null;
  return check.allowed
    ? 'offices.record.allowed'
    : `offices.check.${check.reason ?? 'missing_permission'}`;
}
