import { can, effectivePermissions } from '@/auth/policy';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@/data/errors';
import { appendAudit, db, type PointsLedgerState } from '@/data/store';
import type {
  AuditMetadataValue,
  ID,
  ISODate,
  LocalizedText,
  PointsActivityCode,
  PointsCapacity,
  PointsCategory,
  PointsCategoryCode,
  PointsEntry,
  PointsEventActivity,
  PointsSource,
  PointsTerm,
  PointsTermHeader,
  PointsVoteCapacity,
  Subject,
} from '@/domain';
import { capacitiesFromRoles } from '@/domain/offices';
import {
  POINTS_CATALOGUE,
  POINTS_REASON_LENGTH,
  pointsCycle,
  pointsCycleWeek,
  pointsMonthOf,
} from '@/domain/rules/points';
import type { Event as OrgEvent } from '@/domain/types/events';
import type { OfficeCode } from '@/domain/types/offices';
import { vmsg } from '@/i18n/validation';
import { toSofiaDateKey } from '@/i18n/format';
import { clock } from '@/lib/clock';
import { createId } from '@/lib/ids';
import { paths } from '@/lib/routes';

import { msg } from '../helpers';
import { notifyUsers } from './notify';

/**
 * Brothers' points (M2k): the mock twin of the band-99 functions `internal.points_*`. One record of the
 * `pointsLedger` collection holds the ledger, the proposals, the closes, the plans and the contacts; the switch is the
 * app setting `points_enabled` (off unless "true"). Every rule repeats the SQL in the same order with the same error
 * class and key. Automatic awards (approved minutes and attendance sheets) are synced at the start of each call, the
 * way the SQL triggers keep them in step.
 */

export const POINTS_SETTING = 'points_enabled';
const LEDGER_ID = 'ledger';
const SEATS: readonly PointsCapacity[] = ['mc', 'sc', 'jc', 'scribe'];
const NO_NAME: LocalizedText = { en: '', bg: '' };

export type EntryRow = PointsLedgerState['entries'][number];
export type ProposalRow = PointsLedgerState['proposals'][number];
export type TermRow = ReturnType<typeof mcTerms>[number];

// ---------------------------------------------------------------------------------------------- state

export function emptyPointsState(): PointsLedgerState {
  return {
    catalogue: POINTS_CATALOGUE.map((c) => ({ ...c })),
    catalogueVersions: [
      {
        version: 1,
        effectiveFrom: '2026-01-01',
        changedBy: null,
        reason: 'The board document, without donations (owner 2026-12-28).',
      },
    ],
    entries: [],
    pending: [],
    proposals: [],
    votes: [],
    closes: [],
    plans: [],
    contacts: [],
    eventActivity: {},
    notified: [],
  };
}

export function loadPoints(): PointsLedgerState {
  return db.get('pointsLedger', LEDGER_ID)?.state ?? emptyPointsState();
}

export function storePoints(state: PointsLedgerState): void {
  db.upsert('pointsLedger', { id: LEDGER_ID, state });
}

export function pointsEnabled(): boolean {
  return db.get('appSettings', POINTS_SETTING)?.value === 'true';
}

/**
 * Turns the feature on or off. Turning it on stamps `enabledAt`: only minutes approved and sheets recorded from then
 * on are scored, the way the SQL triggers fire only on later changes (no backfill, DECISIONS M2k).
 */
export function setPointsEnabled(enabled: boolean): void {
  if (enabled && !pointsEnabled()) {
    const state = loadPoints();
    state.enabledAt = clock.nowIso();
    storePoints(state);
  }
  db.upsert('appSettings', { id: POINTS_SETTING, value: enabled ? 'true' : 'false' });
}

export function today(): ISODate {
  return toSofiaDateKey(clock.now());
}

function dayNumber(d: ISODate): number {
  return Math.floor(Date.parse(`${d}T00:00:00Z`) / 86_400_000);
}

function addDays(d: ISODate, n: number): ISODate {
  return new Date((dayNumber(d) + n) * 86_400_000).toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------------------------- errors

/** A refusal; the generic one carries no key, the same as the adapter's mapping of a plain PT403. */
export function forbidden(
  key?: string,
  reason: 'permission_denied' | 'self_action' = 'permission_denied',
) {
  return key ? new ForbiddenError(reason, undefined, key) : new ForbiddenError(reason);
}

export function conflict(key: string) {
  return new ConflictError(key);
}

export function invalid(field: string, key: string, params?: Record<string, number>) {
  return new ValidationError({ [field]: params ? vmsg(key, params) : key }, key);
}

export function notFound(
  type: 'points_entry' | 'points_proposal' | 'chapter' | 'person' | 'event',
  id: string,
) {
  return new NotFoundError(type, id);
}

// ---------------------------------------------------------------------------------------------- the caller

/** `internal.points_caller`: an active account, then the switch. */
export function pointsCaller(subject: Subject): void {
  if (subject.accountStatus !== 'active') throw new ForbiddenError('account_inactive');
  if (!pointsEnabled()) throw forbidden('pointsDb.errors.disabled');
}

function rolesAt(subject: Subject, chapterId: ID) {
  return subject.roles
    .filter(
      (r) =>
        (r.scope.level === 'chapter' || r.scope.level === 'multi_chapter') &&
        (r.scope.chapterIds ?? []).includes(chapterId),
    )
    .map((r) => r.role);
}

function heldOffices(userId: ID, chapterId: ID): OfficeCode[] {
  const t = today();
  return db
    .find(
      'officeTerms',
      (x) =>
        x.chapterId === chapterId &&
        x.closedOn === null &&
        x.startsOn <= t &&
        (x.userId === userId ||
          (x.personId !== null && db.get('personRecords', x.personId)?.claimedUserId === userId)),
    )
    .map((x) => x.officeCode);
}

/** `internal.points_capacities`: mc, sc, jc, scribe (role or open started term), in that order. */
export function capacitiesAt(subject: Subject, chapterId: ID): PointsCapacity[] {
  if (subject.accountStatus !== 'active') return [];
  const caps = capacitiesFromRoles(
    rolesAt(subject, chapterId),
    heldOffices(subject.userId, chapterId),
  );
  return SEATS.filter((s) => caps.includes(s));
}

export function isChairman(subject: Subject, chapterId: ID): boolean {
  return subject.accountStatus === 'active' && rolesAt(subject, chapterId).includes('ch_chairman');
}

/** `internal.points_is_admin`: points.admin at system scope. */
export function isPointsAdmin(subject: Subject): boolean {
  return effectivePermissions(subject).some(
    (g) => g.permission === 'points.admin' && g.scope.level === 'system',
  );
}

export function isOfficerReader(subject: Subject, chapterId: ID): boolean {
  return (
    isPointsAdmin(subject) ||
    capacitiesAt(subject, chapterId).length > 0 ||
    isChairman(subject, chapterId)
  );
}

export function isChapterReader(subject: Subject, chapterId: ID): boolean {
  return (
    isOfficerReader(subject, chapterId) ||
    effectivePermissions(subject).some(
      (g) =>
        g.permission === 'points.read' &&
        (g.scope.level === 'chapter' || g.scope.level === 'multi_chapter') &&
        (g.scope.chapterIds ?? []).includes(chapterId),
    )
  );
}

export function isNationalReader(subject: Subject): boolean {
  return effectivePermissions(subject).some(
    (g) =>
      g.permission === 'points.read' &&
      (g.scope.level === 'national' || g.scope.level === 'system'),
  );
}

// ---------------------------------------------------------------------------------------------- brothers

/** `internal.points_subject_of_user`: the claimed registry record, else the account. */
export function subjectOfUser(userId: ID): ID {
  return db.find('personRecords', (p) => p.claimedUserId === userId)[0]?.id ?? userId;
}

/** `internal.points_user_of`. */
export function userOf(subjectId: ID): ID | null {
  const person = db.get('personRecords', subjectId);
  if (person)
    return person.claimedUserId && db.get('members', person.claimedUserId)
      ? person.claimedUserId
      : null;
  return db.get('members', subjectId) ? subjectId : null;
}

export function personOf(subjectId: ID): ID | null {
  return db.get('personRecords', subjectId) ? subjectId : null;
}

export function subjectChapter(subjectId: ID): ID | null {
  return (
    db.get('personRecords', subjectId)?.chapterId ?? db.get('members', subjectId)?.chapterId ?? null
  );
}

export function subjectDisplay(subjectId: ID): LocalizedText {
  const user = userOf(subjectId);
  const member = user ? db.get('members', user) : undefined;
  if (member) return member.displayName;
  const person = db.get('personRecords', subjectId);
  if (person) {
    const en = `${person.firstNameEn} ${person.lastNameEn}`.trim();
    const bg =
      `${person.firstNameBg ?? person.firstNameEn} ${person.lastNameBg ?? person.lastNameEn}`.trim();
    return { en, bg };
  }
  return NO_NAME;
}

/** `internal.points_scorable`: an active member of the chapter (owner answer Q2). */
export function scorable(subjectId: ID, chapterId: ID): boolean {
  const person = db.get('personRecords', subjectId);
  if (person) return person.chapterId === chapterId && person.memberType === 'active';
  const member = db.get('members', subjectId);
  if (!member) return false;
  return (
    member.chapterId === chapterId &&
    member.memberType === 'active' &&
    db.get('users', subjectId)?.status === 'active'
  );
}

/** `internal.points_brothers`: the scored brothers of the chapter today. */
export function brothersOf(chapterId: ID): ID[] {
  const people = db
    .find('personRecords', (p) => p.chapterId === chapterId && scorable(p.id, chapterId))
    .map((p) => p.id);
  const accounts = db
    .find(
      'members',
      (m) =>
        m.chapterId === chapterId &&
        m.memberType === 'active' &&
        db.get('users', m.userId)?.status === 'active' &&
        !db.find('personRecords', (p) => p.claimedUserId === m.userId).length,
    )
    .map((m) => m.userId);
  return [...people, ...accounts];
}

export function byName(a: ID, b: ID): number {
  return subjectDisplay(a).bg.localeCompare(subjectDisplay(b).bg, 'bg') || a.localeCompare(b);
}

/** `internal.points_seat_holders`: by role or an open, started term; active members only. */
export function seatHolders(chapterId: ID, seat: PointsCapacity): ID[] {
  const role = { mc: 'ch_mc', sc: 'ch_sc', jc: 'ch_jc', scribe: 'ch_sec' }[seat];
  const t = today();
  const byTerm = db
    .find(
      'officeTerms',
      (x) =>
        x.chapterId === chapterId &&
        x.officeCode === seat &&
        x.closedOn === null &&
        x.startsOn <= t,
    )
    .map(
      (x) =>
        x.userId ??
        (x.personId ? (db.get('personRecords', x.personId)?.claimedUserId ?? null) : null),
    );
  const byRole = db
    .find(
      'roleAssignments',
      (ra) =>
        ra.role === role &&
        ra.endedAt === null &&
        (ra.scope.level === 'chapter' || ra.scope.level === 'multi_chapter') &&
        (ra.scope.chapterIds ?? []).includes(chapterId),
    )
    .map((ra) => ra.userId);
  return [...new Set([...byTerm, ...byRole])]
    .filter((u): u is ID => !!u && db.get('users', u)?.status === 'active')
    .sort();
}

export function chairmenOf(chapterId: ID): ID[] {
  return [
    ...new Set(
      db
        .find(
          'roleAssignments',
          (ra) =>
            ra.role === 'ch_chairman' &&
            ra.endedAt === null &&
            (ra.scope.chapterIds ?? []).includes(chapterId) &&
            db.get('users', ra.userId)?.status === 'active',
        )
        .map((ra) => ra.userId),
    ),
  ].sort();
}

export function subjectSeats(subjectId: ID, chapterId: ID): PointsCapacity[] {
  const user = userOf(subjectId);
  return SEATS.filter((s) => user !== null && seatHolders(chapterId, s).includes(user));
}

export function isSelf(actor: ID, subjectId: ID): boolean {
  return actor === subjectId || userOf(subjectId) === actor;
}

export function mayReadSubject(subject: Subject, subjectId: ID): boolean {
  const user = userOf(subjectId);
  const chapter = subjectChapter(subjectId);
  return (
    isSelf(subject.userId, subjectId) ||
    (subject.memberType === 'parent' && user !== null && subject.linkedMemberIds.includes(user)) ||
    (chapter !== null && isChapterReader(subject, chapter))
  );
}

// ---------------------------------------------------------------------------------------------- terms

export function mcTerms(chapterId: ID) {
  return db
    .find('officeTerms', (t) => t.chapterId === chapterId && t.officeCode === 'mc')
    .filter((t) => t.closedOn === null || t.closedOn >= t.startsOn)
    .sort((a, b) => b.startsOn.localeCompare(a.startsOn) || b.createdAt.localeCompare(a.createdAt));
}

/** `internal.points_term`: the MC term covering the date (start to close); the latest start wins. */
export function termOn(chapterId: ID, on: ISODate): TermRow | null {
  return (
    mcTerms(chapterId).find((t) => t.startsOn <= on && (t.closedOn === null || on <= t.closedOn)) ??
    null
  );
}

export function termLastDay(t: TermRow): ISODate {
  if (t.closedOn !== null) return t.closedOn;
  return t.endsOn > today() ? t.endsOn : today();
}

/** `internal.points_read_term`. */
export function readTerm(chapterId: ID, termId: ID | null | undefined): TermRow | null {
  if (termId) {
    const t = mcTerms(chapterId).find((x) => x.id === termId);
    if (!t) throw notFound('chapter', termId);
    return t;
  }
  return termOn(chapterId, today()) ?? mcTerms(chapterId)[0] ?? null;
}

export function termJson(t: TermRow | null): PointsTerm | null {
  if (!t || !t.chapterId) return null;
  const d = today();
  const holder = t.personId ?? t.userId;
  return {
    id: t.id,
    chapterId: t.chapterId,
    mcName: holder ? subjectDisplay(holder) : null,
    startsOn: t.startsOn,
    endsOn: t.endsOn,
    closedOn: t.closedOn,
    current: t.startsOn <= d && (t.closedOn === null || d <= t.closedOn),
  };
}

export function termHeader(t: TermRow | null): PointsTermHeader | null {
  const j = termJson(t);
  if (!j || !t) return null;
  return {
    ...j,
    cycle: j.current ? pointsCycle(t.startsOn, today()) : null,
    week: j.current ? pointsCycleWeek(t.startsOn, today()) : null,
  };
}

// ---------------------------------------------------------------------------------------------- the ledger

export function category(state: PointsLedgerState, code: string): PointsCategory | undefined {
  return state.catalogue.find((c) => c.code === code);
}

export function isReversed(state: PointsLedgerState, entryId: ID): boolean {
  return state.entries.some((r) => r.reversesId === entryId);
}

export function net(e: Pick<EntryRow, 'kind' | 'points'>): number {
  return e.kind === 'reversal' ? -e.points : e.points;
}

export function monthClosed(state: PointsLedgerState, chapterId: ID, month: ISODate): boolean {
  return state.closes.some((c) => c.chapterId === chapterId && c.month === month);
}

export function entryJson(state: PointsLedgerState, e: EntryRow): PointsEntry {
  return {
    id: e.id,
    kind: e.kind,
    categoryCode: e.categoryCode,
    activityDate: e.activityDate,
    bookedMonth: e.bookedMonth,
    cycle: e.cycle,
    basePoints: e.basePoints,
    multiplier: e.multiplier,
    points: e.points,
    source: e.source,
    giverCapacity: e.giverCapacity,
    reason: e.reason,
    reversesId: e.reversesId,
    reversed: isReversed(state, e.id),
    createdAt: e.createdAt,
  };
}

interface WriteInput {
  subjectId: ID;
  chapterId: ID;
  term: TermRow;
  categoryCode: PointsCategoryCode;
  activityDate: ISODate;
  kind: 'award' | 'reversal';
  reversesId?: ID | null;
  source: PointsSource;
  sourceRef?: ID | null;
  reason?: string | null;
  actorId?: ID | null;
  capacity?: PointsVoteCapacity | null;
  points?: number | null;
  booked?: ISODate | null;
}

/** `internal.points_write`: the one ledger writer, and the "you received points" notification. */
export function writeEntry(state: PointsLedgerState, input: WriteInput): EntryRow {
  let base: number;
  let mult: 1 | 2;
  let booked: ISODate;
  const original = input.reversesId
    ? state.entries.find((x) => x.id === input.reversesId)
    : undefined;
  if (input.kind === 'reversal' && original) {
    base = original.basePoints;
    mult = original.multiplier;
    booked = input.booked ?? original.bookedMonth;
  } else {
    const c = category(state, input.categoryCode);
    base = input.points ?? c?.basePoints ?? 1;
    mult =
      input.source === 'discretion' || input.source === 'exceptional' || input.points != null
        ? 1
        : c?.official
          ? 2
          : 1;
    const own = pointsMonthOf(input.activityDate);
    booked =
      input.booked ?? (monthClosed(state, input.chapterId, own) ? pointsMonthOf(today()) : own);
  }
  const row: EntryRow = {
    id: createId('pts'),
    subjectId: input.subjectId,
    chapterId: input.chapterId,
    termId: input.term.id,
    categoryCode: input.categoryCode,
    activityDate: input.activityDate,
    bookedMonth: booked,
    cycle: pointsCycle(input.term.startsOn, input.activityDate),
    basePoints: base,
    multiplier: mult,
    points: base * mult,
    kind: input.kind,
    reversesId: input.reversesId ?? null,
    source: input.source,
    sourceRef: input.sourceRef ?? null,
    reason: input.reason ?? null,
    giverCapacity: input.capacity ?? null,
    createdBy: input.actorId ?? null,
    createdAt: clock.nowIso(),
  };
  state.entries.push(row);
  if (input.kind === 'award') {
    const user = userOf(input.subjectId);
    const dedupe = input.sourceRef ?? row.id;
    const already = state.notified.includes(`${user}:${dedupe}`);
    if (user && !already) {
      state.notified.push(`${user}:${dedupe}`);
      notifyUsers([user], {
        category: 'chapter',
        title: msg('pointsDb.notifications.awarded.title'),
        body: msg('pointsDb.notifications.awarded.body'),
        link: { to: paths.points(), entityType: 'points_entry', entityId: row.id },
        actorId: input.actorId ?? null,
      });
    }
  }
  return row;
}

/** `internal.points_reason`: 5 to 300 characters, trimmed. */
export function checkReason(reason: string | null | undefined): string {
  const v = (reason ?? '').trim();
  if (v.length < POINTS_REASON_LENGTH.min) {
    throw new ValidationError(
      { reason: vmsg('validation.tooShort', { count: 5 }) },
      'validation.tooShort',
    );
  }
  if (v.length > POINTS_REASON_LENGTH.max) {
    throw new ValidationError(
      { reason: vmsg('validation.tooLong', { count: 300 }) },
      'validation.tooLong',
    );
  }
  return v;
}

export function checkActivityDate(on: ISODate | null | undefined): ISODate {
  if (!on || !/^\d{4}-\d{2}-\d{2}$/.test(on) || on > today()) {
    throw invalid('activityDate', 'pointsDb.errors.futureDate');
  }
  return on;
}

export function subjectChapterOr404(subjectId: ID): ID {
  const c = subjectChapter(subjectId);
  if (!c) throw notFound('person', subjectId);
  return c;
}

/** `internal.points_term_for`. */
export function termFor(subjectId: ID, chapterId: ID, on: ISODate): TermRow {
  if (!scorable(subjectId, chapterId)) throw conflict('pointsDb.errors.notScorable');
  const t = termOn(chapterId, on);
  if (!t) throw conflict('pointsDb.errors.termMissing');
  return t;
}

export function audit(
  subject: Subject,
  action: Parameters<typeof appendAudit>[1]['action'],
  entityType: Parameters<typeof appendAudit>[1]['entityType'],
  entityId: ID,
  chapterId: ID | null,
  summaryKey: string,
  metadata: Record<string, AuditMetadataValue>,
): void {
  appendAudit(subject, {
    action,
    entityType,
    entityId,
    chapterId,
    summary: msg(summaryKey),
    metadata,
  });
}

// ---------------------------------------------------------------------------------------------- automatic awards

/** `internal.points_event_effective`. */
export function eventEffective(state: PointsLedgerState, e: OrgEvent): string {
  if (e.chapterId === null) return 'national_event';
  const stored = state.eventActivity[e.id];
  if (stored) return stored;
  const kind = (e as { kind?: string }).kind;
  if (kind === 'rehearsal') return 'rehearsal';
  switch (e.category) {
    case 'ceremony':
      return 'ritual';
    case 'sports':
      return 'sports';
    case 'social':
      return 'informal_event';
    case 'education':
      return 'training';
    default:
      return 'none';
  }
}

export function eventPoints(state: PointsLedgerState, e: OrgEvent): number {
  const c = category(state, eventEffective(state, e));
  return c && c.active ? c.basePoints * (c.official ? 2 : 1) : 0;
}

interface Wanted {
  subject: ID;
  chapter: ID;
  category: string;
  on: ISODate;
}

/** `internal.points_sync_apply`: the difference between the live awards of a source and the wanted ones. */
function syncApply(
  state: PointsLedgerState,
  source: 'minutes' | 'attendance',
  ref: ID,
  wanted: Wanted[],
): void {
  const live = (x: EntryRow) =>
    x.source === source && x.sourceRef === ref && x.kind === 'award' && !isReversed(state, x.id);
  for (const e of state.entries.filter(live)) {
    if (
      !wanted.some(
        (w) =>
          w.subject === e.subjectId && w.category === e.categoryCode && w.on === e.activityDate,
      )
    ) {
      const term = mcTerms(e.chapterId).find((t) => t.id === e.termId);
      if (!term) continue;
      writeEntry(state, {
        subjectId: e.subjectId,
        chapterId: e.chapterId,
        term,
        categoryCode: e.categoryCode,
        activityDate: e.activityDate,
        kind: 'reversal',
        reversesId: e.id,
        source,
        sourceRef: ref,
      });
    }
  }
  let pending = false;
  for (const w of wanted) {
    const held = state.entries.some(
      (x) =>
        x.source === source &&
        x.sourceRef === ref &&
        x.kind === 'award' &&
        x.subjectId === w.subject &&
        x.categoryCode === w.category &&
        (!isReversed(state, x.id) ||
          state.entries.some((r) => r.reversesId === x.id && r.createdBy !== null)),
    );
    if (held) continue;
    const term = termOn(w.chapter, w.on);
    if (!term) {
      pending = true;
      continue;
    }
    writeEntry(state, {
      subjectId: w.subject,
      chapterId: w.chapter,
      term,
      categoryCode: w.category as PointsCategoryCode,
      activityDate: w.on,
      kind: 'award',
      source,
      sourceRef: ref,
    });
  }
  state.pending = state.pending.filter((p) => !(p.source === source && p.ref === ref));
  if (pending) state.pending.push({ source, ref });
}

function inEventMinutes(eventId: ID, subjectId: ID): boolean {
  return db
    .find('minutes', (m) => m.eventId === eventId && m.status === 'approved')
    .some((m) =>
      m.attendance.some(
        (a) =>
          a.group === 'member' &&
          a.status === 'present' &&
          (a.personId ?? (a.userId ? subjectOfUser(a.userId) : null)) === subjectId,
      ),
    );
}

function syncEvent(state: PointsLedgerState, eventId: ID): void {
  const e = db.get('events', eventId);
  let wanted: Wanted[] = [];
  if (e && e.status === 'published' && e.startsAt <= clock.nowIso()) {
    const code = eventEffective(state, e);
    const c = category(state, code);
    if (code !== 'none' && c?.active) {
      const on = toSofiaDateKey(new Date(e.startsAt));
      const subjects = [
        ...new Set(
          db
            .find('attendance', (a) => a.eventId === e.id && a.status === 'present')
            .map((a) => subjectOfUser(a.userId)),
        ),
      ];
      wanted = subjects
        .map((s) => ({ subject: s, chapter: subjectChapter(s) ?? '', category: code, on }))
        .filter(
          (w) => w.chapter && scorable(w.subject, w.chapter) && !inEventMinutes(e.id, w.subject),
        );
    }
  }
  syncApply(state, 'attendance', eventId, wanted);
}

function syncMinutes(state: PointsLedgerState, minutesId: ID): void {
  const m = db.get('minutes', minutesId);
  let wanted: Wanted[] = [];
  if (m && m.status === 'approved' && category(state, 'ritual')?.active) {
    const subjects = [
      ...new Set(
        m.attendance
          .filter((a) => a.group === 'member' && a.status === 'present')
          .map((a) => a.personId ?? (a.userId ? subjectOfUser(a.userId) : null))
          .filter((s): s is ID => s !== null),
      ),
    ];
    wanted = subjects
      .filter((s) => scorable(s, m.chapterId))
      .map((s) => ({ subject: s, chapter: m.chapterId, category: 'ritual', on: m.meetingDate }));
  }
  syncApply(state, 'minutes', minutesId, wanted);
  if (m?.eventId) syncEvent(state, m.eventId);
}

/**
 * The mock's stand-in for the SQL triggers: minutes approved and sheets recorded since the feature was turned on, and
 * every source that already holds awards or waits for a term, synced to its wanted awards. Nothing happens while the
 * feature is off, and nothing from before it was turned on is scored.
 */
export function syncAutomatic(state: PointsLedgerState): void {
  if (!pointsEnabled()) return;
  const since = state.enabledAt ?? null;
  const after = (at: string | null | undefined) => since !== null && !!at && at >= since;
  const held = (source: 'minutes' | 'attendance') => [
    ...state.entries
      .filter((x) => x.source === source && x.sourceRef)
      .map((x) => x.sourceRef as ID),
    ...state.pending.filter((p) => p.source === source).map((p) => p.ref),
  ];
  const minutes = new Set<ID>([
    ...db.find('minutes', (m) => m.status === 'approved' && after(m.approvedAt)).map((m) => m.id),
    ...held('minutes'),
  ]);
  for (const id of [...minutes].sort()) syncMinutes(state, id);
  const events = new Set<ID>([
    ...db.find('attendance', (a) => after(a.recordedAt)).map((a) => a.eventId),
    ...held('attendance'),
  ]);
  for (const id of [...events].sort()) syncEvent(state, id);
}

/** Loads the state, keeps the automatic awards in step, runs `fn` and stores the state when it changed. */
export function withPoints<T>(fn: (state: PointsLedgerState) => T): T {
  const state = loadPoints();
  const before = JSON.stringify(state);
  syncAutomatic(state);
  const result = fn(state);
  if (JSON.stringify(state) !== before) storePoints(state);
  return result;
}

/** The effective event activity (the event editor's field). */
export function eventActivityJson(state: PointsLedgerState, e: OrgEvent) {
  return {
    eventId: e.id,
    activity: (state.eventActivity[e.id] ?? null) as PointsEventActivity | null,
    effective: eventEffective(state, e) as PointsActivityCode | 'none',
    points: eventPoints(state, e),
    locked: db.find('attendance', (a) => a.eventId === e.id).length > 0,
  };
}

/** Whoever may update the event (the mock's `can_update_event`). */
export function mayUpdateEvent(subject: Subject, e: OrgEvent): boolean {
  return (
    e.organizerId === subject.userId ||
    can(
      subject,
      'event.update',
      e.chapterId ? { chapterId: e.chapterId } : { chapterId: null, level: 'national' },
    )
  );
}

export { addDays, dayNumber, SEATS };
