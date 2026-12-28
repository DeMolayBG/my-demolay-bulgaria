import { can, effectivePermissions } from '@/auth/policy';
import { db, appendAudit, type OfficeTermRecord } from '@/data/store';
import type { ID, LocalizedText, RoleAssignment, Subject } from '@/domain';
import {
  capacitiesFromRoles,
  officeDefinition,
  officeTermState,
  type OfficeCandidate,
} from '@/domain/offices';
import { ageOn } from '@/domain/rules/members';
import { effectiveMemberType } from '@/domain/rules/people';
import type { Role } from '@/domain/types/access';
import type {
  OfficeCode,
  OfficeHolder,
  OfficeRecorder,
  OfficeTermView,
} from '@/domain/types/offices';
import { toSofiaDateKey } from '@/i18n/format';
import { clock } from '@/lib/clock';
import { createId } from '@/lib/ids';

import { msg } from '../helpers';

import { contactOf, personNames } from './people';

/**
 * Shared mock helpers of chapter governance (M2e): the twins of the band-94 `internal.office_*`
 * functions. Time is the mock clock (`internal.now()`'s twin), the calendar day is Sofia's.
 */

const NO_NAME: LocalizedText = { en: '', bg: '' };

/** `internal.office_today()`. */
export function officeToday(): string {
  return toSofiaDateKey(clock.now());
}

/** `internal.office_person_user`: the given account, else the account the record claimed. */
export function personUserOf(personId: ID | null, userId: ID | null): ID | null {
  if (userId) return userId;
  if (!personId) return null;
  const claimed = db.get('personRecords', personId)?.claimedUserId ?? null;
  return claimed && db.get('members', claimed) ? claimed : null;
}

/** `internal.office_person_record`: the given record, else the record the account claimed. */
export function personRecordOf(personId: ID | null, userId: ID | null): ID | null {
  if (personId) return personId;
  if (!userId) return null;
  return db.find('personRecords', (p) => p.claimedUserId === userId)[0]?.id ?? null;
}

/** `internal.office_holder_json`: names only, never contact data. */
export function holderOf(personId: ID | null, userId: ID | null): OfficeHolder {
  const user = personUserOf(personId, userId);
  const record = personRecordOf(personId, userId);
  const member = user ? db.get('members', user) : undefined;
  const person = personId ? db.get('personRecords', personId) : undefined;
  return {
    personId: record,
    userId: user,
    displayName: member?.displayName ?? (person ? personNames(person).display : NO_NAME),
    hasAccount: user !== null,
  };
}

/** The holder, or null when neither id is set (minutes rows). */
export function personJson(personId: ID | null, userId: ID | null): OfficeHolder | null {
  return personId || userId ? holderOf(personId, userId) : null;
}

function registryStatus(diStatus: string | null): string {
  return diStatus && /left|expel|suspend|inactive|deceased/i.test(diStatus) ? 'inactive' : 'active';
}

/** What rule 2 needs about a person (`internal.office_person_ok`'s inputs), or null when unknown. */
export function candidateOf(personId: ID | null, userId: ID | null): OfficeCandidate | null {
  const user = personUserOf(personId, userId);
  const person = personId
    ? db.get('personRecords', personId)
    : user
      ? db.find('personRecords', (p) => p.claimedUserId === user)[0]
      : undefined;
  if (personId && !person) return null;
  const now = clock.now();
  if (user) {
    const member = db.get('members', user);
    if (!member) return null;
    if (person && person.claimedUserId !== user) return null;
    const account = db.get('users', user);
    const birth = member.private.birthDate ?? (person ? contactOf(person).birthDate : null);
    return {
      chapterId: member.chapterId,
      status: account?.status ?? null,
      memberType: member.memberType,
      age: ageOn(birth ?? null, now),
    };
  }
  if (!person) return null;
  const birth = contactOf(person).birthDate;
  return {
    chapterId: person.chapterId,
    status: registryStatus(person.diStatus),
    memberType: effectiveMemberType(person.memberType, birth, now, person.majorityOn),
    age: ageOn(birth, now),
  };
}

/** Is the actor the person (by account or by the registry record they claimed)? */
export function isSelf(actorId: ID, personId: ID | null, userId: ID | null): boolean {
  if (actorId === userId) return true;
  return !!personId && db.get('personRecords', personId)?.claimedUserId === actorId;
}

function scopeCoversChapter(ra: RoleAssignment, chapterId: ID | null): boolean {
  if (chapterId === null) return ra.scope.level === 'national' || ra.scope.level === 'system';
  return (
    (ra.scope.level === 'chapter' || ra.scope.level === 'multi_chapter') &&
    (ra.scope.chapterIds ?? []).includes(chapterId)
  );
}

/** `internal.office_holds_role`: an open row of the role covering the chapter, for an active member. */
export function holdsRole(userId: ID | null, role: Role, chapterId: ID | null): boolean {
  if (!userId || db.get('users', userId)?.status !== 'active') return false;
  return db
    .find(
      'roleAssignments',
      (ra) => ra.userId === userId && ra.role === role && ra.endedAt === null,
    )
    .some((ra) => scopeCoversChapter(ra, chapterId));
}

/** The roles a subject holds at the chapter (the session's own subject, so the demo switcher counts). */
function subjectRolesAt(subject: Subject, chapterId: ID): Role[] {
  return subject.roles
    .filter(
      (r) =>
        (r.scope.level === 'chapter' || r.scope.level === 'multi_chapter') &&
        (r.scope.chapterIds ?? []).includes(chapterId),
    )
    .map((r) => r.role);
}

/** `internal.office_capacities`: mc, chairman, scribe_from_minutes. */
export function capacitiesOf(subject: Subject, chapterId: ID | null): OfficeRecorder[] {
  if (chapterId === null || subject.accountStatus !== 'active') return [];
  const today = officeToday();
  const held = db
    .find(
      'officeTerms',
      (t) =>
        t.userId === subject.userId &&
        t.chapterId === chapterId &&
        t.closedOn === null &&
        t.startsOn <= today,
    )
    .map((t) => t.officeCode);
  return capacitiesFromRoles(subjectRolesAt(subject, chapterId), held);
}

/**
 * `internal.office_may_see_full` (20260101940100): the basis, the history and the absence flags of a
 * chapter's offices, to whoever may record there (the grant or a recording capacity) and the admins.
 */
export function maySeeOfficeRecord(subject: Subject, chapterId: ID | null): boolean {
  return (
    can(subject, 'office.record', officeTarget(chapterId)) ||
    capacitiesOf(subject, chapterId).length > 0 ||
    isGovernanceAdmin(subject)
  );
}

/** Holds a subject the permission at system scope (`internal.holds_at_scope(..., 'system')`)? */
export function holdsAtSystem(subject: Subject, permission: Parameters<typeof can>[1]): boolean {
  return effectivePermissions(subject).some(
    (g) => g.permission === permission && g.scope.level === 'system',
  );
}

/** `internal.office_target`. */
export function officeTarget(chapterId: ID | null) {
  return chapterId === null ? { chapterId: null, level: 'national' as const } : { chapterId };
}

/** The governance admins: person.read nationally (EO, National Representative, National Secretary, sysadmin). */
export function isGovernanceAdmin(subject: Subject): boolean {
  return can(subject, 'person.read', { chapterId: null, level: 'national' });
}

/** `internal.office_term_json`. */
export function termView(term: OfficeTermRecord, full: boolean): OfficeTermView {
  const recorder = full ? db.get('members', term.recordedBy) : undefined;
  return {
    id: term.id,
    chapterId: term.chapterId,
    officeCode: term.officeCode,
    state: officeTermState(term, officeToday()),
    holder: holderOf(term.personId, term.userId),
    startsOn: term.startsOn,
    endsOn: term.endsOn,
    closedOn: term.closedOn,
    closeReason: term.closeReason,
    basis: full ? term.basis : null,
    minutesId: full ? term.minutesId : null,
    recordedBy: recorder ? { id: recorder.userId, displayName: recorder.displayName } : null,
  };
}

function scopeOfTerm(term: OfficeTermRecord): RoleAssignment['scope'] {
  return term.chapterId === null
    ? { level: 'national' }
    : { level: 'chapter', chapterIds: [term.chapterId] };
}

function sameScope(a: RoleAssignment['scope'], b: RoleAssignment['scope']): boolean {
  if (a.level !== b.level) return false;
  if (a.level === 'chapter' || a.level === 'multi_chapter') {
    const mine = a.chapterIds ?? [];
    const ids = b.chapterIds ?? [];
    return mine.length === ids.length && mine.every((id) => ids.includes(id));
  }
  return true;
}

/**
 * Rule 4, `internal.office_project`: an open term with a role and an account opens a role row
 * (source `office`) and closes the person's manual row of the same role and scope (owner answer 4),
 * each with its `role.*` audit entry. Returns the new row and the closed manual rows.
 */
export function projectOffice(
  term: OfficeTermRecord,
  actor: Subject | null,
): { assignment: RoleAssignment | null; closedManual: ID[] } {
  const role = officeDefinition(term.officeCode).grantsRole;
  const none = { assignment: null, closedManual: [] as ID[] };
  if (!role || !term.userId || term.closedOn) return none;
  const member = db.get('members', term.userId);
  if (!member || member.memberType === 'parent') return none;
  const existing = db.find(
    'roleAssignments',
    (ra) => ra.officeTermId === term.id && ra.endedAt === null,
  )[0];
  if (existing) return { assignment: existing, closedManual: [] };
  const scope = scopeOfTerm(term);
  const at = clock.nowIso();
  const closedManual: ID[] = [];
  for (const ra of db.find(
    'roleAssignments',
    (r) =>
      r.userId === term.userId &&
      r.role === role &&
      r.source === 'manual' &&
      r.endedAt === null &&
      sameScope(r.scope, scope),
  )) {
    db.upsert('roleAssignments', { ...ra, endedAt: at });
    closedManual.push(ra.id);
    appendAudit(actor, {
      action: 'role.removed',
      entityType: 'role_assignment',
      entityId: term.userId,
      chapterId: member.chapterId,
      summary: msg('governanceDb.audit.manualRoleReplaced'),
      metadata: { assignmentId: ra.id, role, source: 'manual', officeTermId: term.id },
    });
  }
  const twin = db.find(
    'roleAssignments',
    (r) =>
      r.userId === term.userId &&
      r.role === role &&
      r.source === 'office' &&
      r.endedAt === null &&
      sameScope(r.scope, scope),
  )[0];
  if (twin) return { assignment: null, closedManual };
  const assignment: RoleAssignment = {
    id: createId('ra'),
    userId: term.userId,
    role,
    scope,
    source: 'office',
    mappingId: null,
    officeTermId: term.id,
    assignedBy: actor?.userId ?? null,
    assignedAt: at,
    reason: `office:${term.basis}`,
    endedAt: null,
  };
  db.upsert('roleAssignments', assignment);
  appendAudit(actor, {
    action: 'role.assigned',
    entityType: 'role_assignment',
    entityId: term.userId,
    chapterId: member.chapterId,
    summary: msg('governanceDb.audit.roleFromOffice'),
    metadata: { assignmentId: assignment.id, role, source: 'office', officeTermId: term.id },
  });
  return { assignment, closedManual };
}

/** `internal.office_unproject`: ends the role row a term projected. */
export function unprojectOffice(term: OfficeTermRecord, actor: Subject | null): ID | null {
  const ra = db.find('roleAssignments', (r) => r.officeTermId === term.id && r.endedAt === null)[0];
  if (!ra) return null;
  db.upsert('roleAssignments', { ...ra, endedAt: clock.nowIso() });
  appendAudit(actor, {
    action: 'role.removed',
    entityType: 'role_assignment',
    entityId: ra.userId,
    chapterId: db.get('members', ra.userId)?.chapterId ?? null,
    summary: msg('governanceDb.audit.roleEndedWithOffice'),
    metadata: { assignmentId: ra.id, role: ra.role, source: 'office', officeTermId: term.id },
  });
  return ra.id;
}

/** The open Chairmen of a chapter (by role, any source). */
export function chapterChairmen(chapterId: ID): ID[] {
  return [
    ...new Set(
      db
        .find(
          'roleAssignments',
          (ra) =>
            ra.role === 'ch_chairman' && ra.endedAt === null && scopeCoversChapter(ra, chapterId),
        )
        .map((ra) => ra.userId)
        .filter((id) => db.get('users', id)?.status === 'active'),
    ),
  ].sort();
}

/** The open term of an office at a chapter (null chapter: the national office). */
export function openTerm(
  chapterId: ID | null,
  officeCode: OfficeCode,
): OfficeTermRecord | undefined {
  return db.find(
    'officeTerms',
    (t) => t.chapterId === chapterId && t.officeCode === officeCode && t.closedOn === null,
  )[0];
}

/** Does the user hold an open term (started) of one of the offices at the chapter? */
export function holdsTerm(userId: ID, chapterId: ID, offices: readonly OfficeCode[]): boolean {
  if (db.get('users', userId)?.status !== 'active') return false;
  const today = officeToday();
  return db
    .find(
      'officeTerms',
      (t) =>
        t.chapterId === chapterId &&
        offices.includes(t.officeCode) &&
        t.closedOn === null &&
        t.startsOn <= today,
    )
    .some((t) => personUserOf(t.personId, t.userId) === userId);
}
