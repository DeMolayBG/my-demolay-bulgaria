import { ForbiddenError, ValidationError } from '@/data/errors';
import type { PointsRepository } from '@/data/repositories';
import { appendAudit, db, mockCall, requireSubject, type PointsLedgerState } from '@/data/store';
import type {
  ID,
  ISODate,
  PointsCapacity,
  PointsCategoryCode,
  PointsChapterTable,
  PointsConsole,
  PointsCycles,
  PointsInactiveRow,
  PointsLeadLag,
  PointsLeadLagValues,
  PointsMonth,
  PointsMyRole,
  PointsNationalRow,
  PointsPerson,
  PointsProposal,
  PointsProposalInput,
  PointsSuggestion,
  PointsTactic,
  PointsTermSummary,
  PointsVoteCapacity,
  PointsWeekPlan,
  Subject,
} from '@/domain';
import {
  POINTS_CONTACTED_DAYS,
  POINTS_INACTIVE_DAYS,
  POINTS_PROPOSAL_DAYS,
  isMonday,
  planDoneEditable,
  planEditable,
  planScore,
  pointsCycle,
  pointsCycleWeek,
  pointsMonthOf,
  validTactics,
} from '@/domain/rules/points';
import { toSofiaDateKey } from '@/i18n/format';
import { clock } from '@/lib/clock';
import { createId } from '@/lib/ids';

import { msg } from '../helpers';
import { notifyUsers } from '../services/notify';
import {
  SEATS,
  addDays,
  audit,
  brothersOf,
  byName,
  capacitiesAt,
  category,
  chairmenOf,
  checkActivityDate,
  checkReason,
  conflict,
  entryJson,
  eventActivityJson,
  eventEffective,
  forbidden,
  invalid,
  isChairman,
  isChapterReader,
  isNationalReader,
  isOfficerReader,
  isPointsAdmin,
  isReversed,
  isSelf,
  loadPoints,
  mayReadSubject,
  mayUpdateEvent,
  mcTerms,
  monthClosed,
  net,
  notFound,
  pointsCaller,
  pointsEnabled,
  readTerm,
  scorable,
  seatHolders,
  setPointsEnabled,
  subjectChapter,
  subjectChapterOr404,
  subjectDisplay,
  subjectOfUser,
  subjectSeats,
  termFor,
  termHeader,
  termJson,
  termLastDay,
  termOn,
  today,
  userOf,
  withPoints,
  writeEntry,
  type EntryRow,
  type ProposalRow,
  type TermRow,
} from '../services/points';

/**
 * Brothers' points (M2k): the mock twin of the band-99 RPCs. Every check runs in the SQL order with the same error class
 * and key; automatic awards are synced at the start of each call (`withPoints`), the way the SQL triggers keep them.
 */

const MANAGE_LINK = (tab: 'proposals' | 'close') => `/chapter/points/manage?tab=${tab}`;

function chapterOr404(chapterId: ID): void {
  if (!db.get('chapters', chapterId)) throw notFound('chapter', chapterId);
}

function officerOr403(subject: Subject, chapterId: ID): void {
  chapterOr404(chapterId);
  if (!isOfficerReader(subject, chapterId)) throw forbidden('pointsDb.errors.notOfficer');
}

function sum(rows: readonly Pick<EntryRow, 'kind' | 'points'>[]): number {
  return rows.reduce((t, e) => t + net(e), 0);
}

function round(v: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

function sofiaDay(iso: string): ISODate {
  return toSofiaDateKey(new Date(iso));
}

// ---------------------------------------------------------------------------------------------- summaries

function officialRate(
  state: PointsLedgerState,
  chapterId: ID,
  from: ISODate,
  to: ISODate,
): number | null {
  let present = 0;
  let eligible = 0;
  for (const m of db.find('minutes', (x) => x.chapterId === chapterId && x.status === 'approved')) {
    if (m.meetingDate < from || m.meetingDate > to) continue;
    for (const a of m.attendance.filter((x) => x.group === 'member')) {
      eligible += 1;
      if (a.status === 'present') present += 1;
    }
  }
  for (const e of db.find('events', (x) => x.chapterId === chapterId && x.status === 'published')) {
    const on = sofiaDay(e.startsAt);
    if (on < from || on > to) continue;
    if (!['ritual', 'rehearsal'].includes(eventEffective(state, e))) continue;
    if (db.find('minutes', (m) => m.eventId === e.id && m.status === 'approved').length) continue;
    for (const a of db.find('attendance', (x) => x.eventId === e.id)) {
      eligible += 1;
      if (a.status === 'present') present += 1;
    }
  }
  return eligible === 0 ? null : round(present / eligible, 4);
}

function executionAverage(
  state: PointsLedgerState,
  chapterId: ID,
  from: ISODate,
  to: ISODate,
): number | null {
  const scores = state.plans
    .filter(
      (p) =>
        p.chapterId === chapterId &&
        p.weekStart >= from &&
        p.weekStart <= to &&
        p.tactics.length > 0,
    )
    .map((p) => p.tactics.filter((t) => t.done).length / p.tactics.length);
  if (scores.length === 0) return null;
  return round(scores.reduce((a, b) => a + b, 0) / scores.length, 4);
}

function cycleTotals(
  state: PointsLedgerState,
  filter: (e: EntryRow) => boolean,
): [number, number, number, number] {
  const totals: [number, number, number, number] = [0, 0, 0, 0];
  for (const e of state.entries.filter(filter)) {
    const i = Math.min(4, Math.max(1, e.cycle)) - 1;
    totals[i] = (totals[i] ?? 0) + net(e);
  }
  return totals;
}

function termSummary(state: PointsLedgerState, t: TermRow): PointsTermSummary {
  const per = new Map<ID, number>();
  for (const e of state.entries.filter((x) => x.termId === t.id)) {
    per.set(e.subjectId, (per.get(e.subjectId) ?? 0) + net(e));
  }
  const scored = [...per.values()].filter((v) => v > 0);
  const total = [...per.values()].reduce((a, b) => a + b, 0);
  const term = termJson(t);
  if (!term) throw notFound('chapter', t.id);
  return {
    ...term,
    total,
    scoredBrothers: scored.length,
    averagePerBrother: scored.length
      ? round(scored.reduce((a, b) => a + b, 0) / scored.length, 1)
      : null,
    officialAttendanceRate: officialRate(state, term.chapterId, t.startsOn, termLastDay(t)),
    cycles: cycleTotals(state, (e) => e.termId === t.id),
    executionAverage: executionAverage(state, term.chapterId, t.startsOn, termLastDay(t)),
  };
}

// ---------------------------------------------------------------------------------------------- proposals

/** `internal.points_proposal_live`: open and older than 30 days reads as expired. */
function proposalLive(p: ProposalRow): ProposalRow['state'] {
  if (
    p.state === 'open' &&
    Date.parse(p.createdAt) < clock.now().getTime() - POINTS_PROPOSAL_DAYS * 86_400_000
  ) {
    return 'expired';
  }
  return p.state;
}

function votesOf(state: PointsLedgerState, proposalId: ID) {
  return state.votes.filter((v) => v.proposalId === proposalId);
}

/** `internal.points_seat_needs`. */
function seatNeeds(
  state: PointsLedgerState,
  p: ProposalRow,
  seat: PointsCapacity,
): 'stand_in' | 'vacant' | 'holder' {
  if (subjectSeats(p.subjectId, p.chapterId).includes(seat)) return 'stand_in';
  const holders = seatHolders(p.chapterId, seat);
  if (holders.length === 0) return 'vacant';
  const voters = votesOf(state, p.id).map((v) => v.userId);
  if (holders.every((u) => voters.includes(u))) return 'stand_in';
  return 'holder';
}

/** `internal.points_my_seat`: the seat the actor fills now, and as what. */
function mySeat(
  state: PointsLedgerState,
  p: ProposalRow,
  subject: Subject,
): { seat: PointsCapacity; capacity: PointsVoteCapacity } | null {
  const votes = votesOf(state, p.id);
  if (votes.some((v) => v.userId === subject.userId) || isSelf(subject.userId, p.subjectId)) {
    return null;
  }
  for (const s of SEATS) {
    if (
      !votes.some((v) => v.seat === s) &&
      seatHolders(p.chapterId, s).includes(subject.userId) &&
      seatNeeds(state, p, s) === 'holder'
    ) {
      return { seat: s, capacity: s };
    }
  }
  if (isChairman(subject, p.chapterId)) {
    for (const s of SEATS) {
      if (!votes.some((v) => v.seat === s) && seatNeeds(state, p, s) === 'stand_in') {
        return { seat: s, capacity: 'chairman' };
      }
    }
  }
  return null;
}

function proposalJson(state: PointsLedgerState, p: ProposalRow, subject: Subject): PointsProposal {
  const votes = votesOf(state, p.id);
  const live = proposalLive(p);
  return {
    id: p.id,
    chapterId: p.chapterId,
    subjectId: p.subjectId,
    displayName: subjectDisplay(p.subjectId),
    kind: p.kind,
    categoryCode: p.categoryCode,
    points: p.points,
    reason: p.reason,
    activityDate: p.activityDate,
    reversesId: p.reversesId,
    proposerCapacity: p.proposerCapacity,
    state: live,
    createdAt: p.createdAt,
    decidedAt: p.decidedAt,
    seats: SEATS.map((s) => {
      const v = votes.find((x) => x.seat === s);
      return {
        seat: s,
        vote: v ? { capacity: v.capacity, seat: v.seat, vote: v.vote, votedAt: v.votedAt } : null,
        standIn: v && (v.capacity === 'chairman' || v.capacity === 'sysadmin') ? v.capacity : null,
      };
    }),
    mySeat: live === 'open' ? (mySeat(state, p, subject)?.seat ?? null) : null,
    mine: p.proposedBy === subject.userId,
  };
}

/** `internal.points_proposal_from`: the checks and the row of a proposal (or of the sysadmin's change). */
function proposalFrom(
  state: PointsLedgerState,
  input: PointsProposalInput,
  subject: Subject,
  capacity: PointsCapacity | undefined,
  admin: boolean,
): ProposalRow {
  let subjectId = input.subjectId;
  const original = input.reversesId
    ? state.entries.find((x) => x.id === input.reversesId)
    : undefined;
  if (input.reversesId) {
    if (!original) throw notFound('points_entry', input.reversesId);
    subjectId = original.subjectId;
  }
  const chapterId = subjectChapterOr404(subjectId);
  if (!admin && capacitiesAt(subject, chapterId).length === 0) {
    throw forbidden('pointsDb.errors.notOfficer');
  }
  if (isSelf(subject.userId, subjectId)) {
    throw forbidden('pointsDb.errors.selfAction', 'self_action');
  }
  const reason = checkReason(input.reason);
  const base = {
    id: createId('ppr'),
    chapterId,
    subjectId,
    reason,
    proposedBy: subject.userId,
    proposerCapacity: (capacity ?? 'mc') as PointsVoteCapacity,
    state: 'open' as const,
    entryId: null,
    createdAt: clock.nowIso(),
    decidedAt: null,
  };
  if (original) {
    if (original.kind !== 'award') throw conflict('pointsDb.errors.invalidReversal');
    if (isReversed(state, original.id)) throw conflict('pointsDb.errors.alreadyReversed');
    if (!monthClosed(state, original.chapterId, original.bookedMonth)) {
      throw conflict('pointsDb.errors.monthOpen');
    }
    return {
      ...base,
      termId: original.termId,
      kind: 'after_close_reversal',
      categoryCode: original.categoryCode,
      points: original.points,
      activityDate: original.activityDate,
      reversesId: original.id,
    };
  }
  const on = checkActivityDate(input.activityDate);
  if (input.categoryCode) {
    const c = category(state, input.categoryCode);
    if (!c || !c.active || c.code === 'discretion' || c.code === 'exceptional') {
      throw invalid('categoryCode', 'pointsDb.errors.categoryNotRecorded');
    }
    const t = termFor(subjectId, chapterId, on);
    if (!monthClosed(state, chapterId, pointsMonthOf(on))) {
      throw conflict('pointsDb.errors.monthOpen');
    }
    return {
      ...base,
      termId: t.id,
      kind: 'after_close_award',
      categoryCode: c.code,
      points: c.basePoints * (c.official ? 2 : 1),
      activityDate: on,
      reversesId: null,
    };
  }
  const points = input.points ?? null;
  if (points === null || !Number.isInteger(points) || points < 1 || points > 50) {
    throw new ValidationError(
      { points: 'pointsDb.errors.outOfRange' },
      'pointsDb.errors.outOfRange',
    );
  }
  const t = termFor(subjectId, chapterId, on);
  return {
    ...base,
    termId: t.id,
    kind: 'exceptional',
    categoryCode: 'exceptional',
    points,
    activityDate: on,
    reversesId: null,
  };
}

/** `internal.points_apply`. */
function applyProposal(
  state: PointsLedgerState,
  p: ProposalRow,
  actor: ID,
  capacity: PointsVoteCapacity,
  sourceRef: ID | null,
): EntryRow {
  const term = mcTerms(p.chapterId).find((t) => t.id === p.termId);
  if (!term) throw notFound('chapter', p.termId);
  const common = {
    subjectId: p.subjectId,
    chapterId: p.chapterId,
    term,
    activityDate: p.activityDate,
    sourceRef,
    reason: p.reason,
    actorId: actor,
    capacity,
  };
  if (p.kind === 'after_close_reversal') {
    return writeEntry(state, {
      ...common,
      categoryCode: p.categoryCode,
      kind: 'reversal',
      reversesId: p.reversesId,
      source: 'after_close',
    });
  }
  if (p.kind === 'after_close_award') {
    return writeEntry(state, {
      ...common,
      categoryCode: p.categoryCode,
      kind: 'award',
      source: 'after_close',
      booked: pointsMonthOf(p.activityDate),
    });
  }
  return writeEntry(state, {
    ...common,
    categoryCode: 'exceptional',
    kind: 'award',
    source: 'exceptional',
    points: p.points,
  });
}

function settle(state: PointsLedgerState, p: ProposalRow, subject: Subject): void {
  const votes = votesOf(state, p.id);
  const link = {
    to: MANAGE_LINK('proposals'),
    entityType: 'points_proposal' as const,
    entityId: p.id,
  };
  if (votes.some((v) => v.vote === 'reject')) {
    p.state = 'rejected';
    p.decidedAt = clock.nowIso();
    audit(
      subject,
      'points.proposal_rejected',
      'points_proposal',
      p.id,
      p.chapterId,
      'pointsDb.audit.proposalRejected',
      {
        proposalId: p.id,
      },
    );
    notifyUsers([p.proposedBy], {
      category: 'approvals',
      title: msg('pointsDb.notifications.proposalRejected.title'),
      body: msg('pointsDb.notifications.proposalRejected.body'),
      link,
      actorId: subject.userId,
    });
  } else if (votes.filter((v) => v.vote === 'approve').length === 4) {
    const e = applyProposal(state, p, p.proposedBy, p.proposerCapacity, null);
    p.state = 'approved';
    p.decidedAt = clock.nowIso();
    p.entryId = e.id;
    audit(
      subject,
      'points.proposal_approved',
      'points_proposal',
      p.id,
      p.chapterId,
      'pointsDb.audit.proposalApproved',
      {
        proposalId: p.id,
        entryId: e.id,
        points: e.points,
      },
    );
    notifyUsers([p.proposedBy], {
      category: 'approvals',
      title: msg('pointsDb.notifications.proposalApproved.title'),
      body: msg('pointsDb.notifications.proposalApproved.body'),
      link,
      actorId: subject.userId,
    });
  }
}

// ---------------------------------------------------------------------------------------------- months

function previousMonth(month: ISODate): ISODate {
  const d = new Date(`${month}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - 1);
  return d.toISOString().slice(0, 10);
}

/** `internal.points_close_check`: a month of the term that has ended, not closed, the previous one closed. */
function closable(state: PointsLedgerState, chapterId: ID, month: ISODate, t: TermRow): boolean {
  const first = pointsMonthOf(t.startsOn);
  if (month < first || month > pointsMonthOf(termLastDay(t))) return false;
  if (monthClosed(state, chapterId, month)) return false;
  if (month >= pointsMonthOf(today())) return false;
  return month === first || monthClosed(state, chapterId, previousMonth(month));
}

function monthsOf(t: TermRow): ISODate[] {
  const out: ISODate[] = [];
  const end = pointsMonthOf(termLastDay(t));
  const d = new Date(`${pointsMonthOf(t.startsOn)}T00:00:00Z`);
  while (d.toISOString().slice(0, 10) <= end) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCMonth(d.getUTCMonth() + 1);
  }
  return out;
}

interface GiverGroup {
  month: ISODate;
  capacity: PointsVoteCapacity;
  source: EntryRow['source'];
  entries: number;
  points: number;
}

function consoleJson(state: PointsLedgerState, subject: Subject, chapterId: ID): PointsConsole {
  const t = termOn(chapterId, today());
  const months: PointsMonth[] = t
    ? monthsOf(t).map((m) => {
        const rows = state.entries.filter(
          (e) => e.chapterId === chapterId && e.termId === t.id && e.bookedMonth === m,
        );
        const close = state.closes.find((c) => c.chapterId === chapterId && c.month === m);
        return {
          month: m,
          state: close ? 'closed' : m > pointsMonthOf(today()) ? 'future' : 'open',
          closedAt: close?.closedAt ?? null,
          entries: rows.length,
          brothers: new Set(rows.map((e) => e.subjectId)).size,
          total: sum(rows),
          closable: closable(state, chapterId, m, t),
        };
      })
    : [];
  const groups = new Map<string, GiverGroup>();
  if (t) {
    for (const e of state.entries) {
      if (e.chapterId !== chapterId || e.termId !== t.id || !e.giverCapacity) continue;
      const key = `${e.bookedMonth}|${e.giverCapacity}|${e.source}`;
      const g = groups.get(key) ?? {
        month: e.bookedMonth,
        capacity: e.giverCapacity,
        source: e.source,
        entries: 0,
        points: 0,
      };
      g.entries += 1;
      g.points += net(e);
      groups.set(key, g);
    }
  }
  return {
    chapterId,
    capacities: capacitiesAt(subject, chapterId),
    isChairman: isChairman(subject, chapterId),
    isSysadmin: isPointsAdmin(subject),
    term: termHeader(t),
    brothers: brothersOf(chapterId)
      .sort(byName)
      .map((s) => ({
        subjectId: s,
        displayName: subjectDisplay(s),
        capacities: subjectSeats(s, chapterId),
      })),
    months,
    awardsByGiver: [...groups.values()].sort(
      (a, b) =>
        b.month.localeCompare(a.month) ||
        a.capacity.localeCompare(b.capacity) ||
        a.source.localeCompare(b.source),
    ),
    vacant: SEATS.filter((s) => seatHolders(chapterId, s).length === 0),
  };
}

// ---------------------------------------------------------------------------------------------- inactive

/** `internal.points_presence`: rows of approved minutes and of published events' sheets. */
function presence(subjectId: ID): Array<{ on: ISODate; status: string }> {
  const user = userOf(subjectId);
  const rows: Array<{ on: ISODate; status: string }> = [];
  for (const m of db.find('minutes', (x) => x.status === 'approved')) {
    for (const a of m.attendance.filter((x) => x.group === 'member')) {
      if (
        a.personId === subjectId ||
        a.userId === subjectId ||
        (user !== null && a.userId === user)
      ) {
        rows.push({ on: m.meetingDate, status: a.status });
      }
    }
  }
  if (user) {
    for (const a of db.find('attendance', (x) => x.userId === user)) {
      const e = db.get('events', a.eventId);
      if (e?.status === 'published') rows.push({ on: sofiaDay(e.startsAt), status: a.status });
    }
  }
  return rows;
}

function memberSince(subjectId: ID): ISODate | null {
  const user = userOf(subjectId);
  const member = user ? db.get('members', user) : undefined;
  if (member) return member.joinedAt;
  const person = db.get('personRecords', subjectId);
  return person ? sofiaDay(person.createdAt) : null;
}

// ---------------------------------------------------------------------------------------------- plans

function planJson(state: PointsLedgerState, chapterId: ID, week: ISODate): PointsWeekPlan {
  const w = state.plans.find((p) => p.chapterId === chapterId && p.weekStart === week);
  const t = termOn(chapterId, week);
  const tactics = w?.tactics ?? [];
  return {
    chapterId,
    weekStart: week,
    tactics,
    score: planScore(tactics),
    editable: planEditable(week, today()),
    doneEditable: planDoneEditable(t?.startsOn ?? null, week, today()),
    updatedAt: w?.updatedAt ?? null,
  };
}

const EMPTY_VALUES: PointsLeadLagValues = {
  executionAverage: null,
  officialAttendanceRate: null,
  eventsHeld: 0,
  eventsPlanned: 0,
  contacted: 0,
  points: 0,
  averagePerBrother: null,
  activeBrothers: 0,
  newInitiates: 0,
};

/** `internal.points_cycle_values`: one cycle's indicators (dates clipped to today). */
function cycleValues(state: PointsLedgerState, t: TermRow, cycle: number): PointsLeadLagValues {
  const chapterId = t.chapterId;
  if (!chapterId) return EMPTY_VALUES;
  const from = addDays(t.startsOn, (cycle - 1) * 91);
  const end = cycle === 4 ? termLastDay(t) : addDays(t.startsOn, cycle * 91 - 1);
  const to = end < today() ? end : today();
  const rows = state.entries.filter((e) => e.termId === t.id && e.cycle === cycle);
  const per = new Map<ID, number>();
  for (const e of rows) per.set(e.subjectId, (per.get(e.subjectId) ?? 0) + net(e));
  const active = [...per.values()].filter((v) => v > 0).length;
  const points = sum(rows);
  const inWindow = (iso: string) => sofiaDay(iso) >= from && sofiaDay(iso) <= to;
  return {
    executionAverage: executionAverage(state, chapterId, from, to),
    officialAttendanceRate: officialRate(state, chapterId, from, to),
    eventsHeld: db.find(
      'events',
      (e) =>
        e.chapterId === chapterId &&
        e.status === 'published' &&
        inWindow(e.startsAt) &&
        e.endsAt <= clock.nowIso(),
    ).length,
    eventsPlanned: db.find(
      'events',
      (e) =>
        e.chapterId === chapterId &&
        (e.status === 'published' || e.status === 'cancelled') &&
        inWindow(e.startsAt),
    ).length,
    contacted: state.contacts.filter(
      (c) => c.chapterId === chapterId && c.contactedOn >= from && c.contactedOn <= to,
    ).length,
    points,
    averagePerBrother: active === 0 ? null : round(points / active, 1),
    activeBrothers: active,
    newInitiates: 0,
  };
}

// ---------------------------------------------------------------------------------------------- the repository

export function createMockPointsRepository(): PointsRepository {
  return {
    status: () =>
      mockCall(() => {
        const subject = requireSubject();
        if (subject.accountStatus !== 'active') throw new ForbiddenError('account_inactive');
        return { enabled: pointsEnabled() };
      }),

    setEnabled: (enabled) =>
      mockCall(() => {
        const subject = requireSubject();
        if (subject.accountStatus !== 'active') throw new ForbiddenError('account_inactive');
        if (!isPointsAdmin(subject)) throw forbidden();
        setPointsEnabled(enabled);
        appendAudit(subject, {
          action: 'setting.changed',
          entityType: 'setting',
          entityId: 'points_enabled',
          chapterId: null,
          summary: msg('messages.audit.settingChanged'),
          metadata: { key: 'points_enabled', enabled },
        });
        return { enabled };
      }),

    catalogue: () =>
      mockCall(() => {
        pointsCaller(requireSubject());
        return [...loadPoints().catalogue].sort((a, b) => a.sortOrder - b.sortOrder);
      }),

    setCatalogue: (code, input, reason) =>
      mockCall(() => {
        const subject = requireSubject();
        pointsCaller(subject);
        if (!isPointsAdmin(subject)) throw forbidden();
        return withPoints((state) => {
          const c = category(state, code);
          if (!c || code === 'exceptional' || code === 'discretion')
            throw notFound('points_entry', code);
          const why = checkReason(reason);
          if (
            !Number.isInteger(input.basePoints) ||
            input.basePoints < 1 ||
            input.basePoints > 100
          ) {
            throw new ValidationError(
              { basePoints: 'pointsDb.errors.outOfRange' },
              'pointsDb.errors.outOfRange',
            );
          }
          const version = Math.max(0, ...state.catalogueVersions.map((v) => v.version)) + 1;
          state.catalogueVersions.push({
            version,
            effectiveFrom: today(),
            changedBy: subject.userId,
            reason: why,
          });
          c.basePoints = input.basePoints;
          c.official = input.official;
          c.active = input.active;
          audit(
            subject,
            'points.catalogue_changed',
            'setting',
            'points_catalogue',
            null,
            'pointsDb.audit.catalogueChanged',
            {
              code,
              basePoints: c.basePoints,
              official: c.official,
              active: c.active,
              version,
            },
          );
          return { ...c };
        });
      }),

    chapterTable: (chapterId, termId) =>
      mockCall(() => {
        const subject = requireSubject();
        pointsCaller(subject);
        chapterOr404(chapterId);
        if (!isChapterReader(subject, chapterId)) throw forbidden();
        return withPoints((state): PointsChapterTable => {
          const t = readTerm(chapterId, termId);
          const inTerm = t ? state.entries.filter((e) => e.termId === t.id) : [];
          const subjects = new Set<ID>([
            ...(!t || t.closedOn === null || t.closedOn >= today() ? brothersOf(chapterId) : []),
            ...inTerm.map((e) => e.subjectId),
          ]);
          const rows = [...subjects].sort(byName).map((s) => {
            const mine = inTerm.filter((e) => e.subjectId === s);
            const counts = new Map<PointsCategoryCode, number>();
            for (const e of mine) {
              counts.set(
                e.categoryCode,
                (counts.get(e.categoryCode) ?? 0) + (e.kind === 'award' ? 1 : -1),
              );
            }
            const byCategory: Partial<Record<PointsCategoryCode, number>> = {};
            for (const [k, n] of counts) if (n > 0) byCategory[k] = n;
            return {
              subjectId: s,
              displayName: subjectDisplay(s),
              total: sum(mine),
              official: sum(mine.filter((e) => e.multiplier === 2)),
              unofficial: sum(mine.filter((e) => e.multiplier === 1)),
              byCategory,
            };
          });
          return { chapterId, term: termHeader(t), chapterTotal: sum(inTerm), rows };
        });
      }),

    person: (subjectIdIn, termId) =>
      mockCall(() => {
        const subject = requireSubject();
        pointsCaller(subject);
        // An account id (a parent's linked child) resolves to the brother's subject key.
        const subjectId = subjectOfUser(subjectIdIn ?? subject.userId);
        const chapterId = subjectChapter(subjectId);
        if (!chapterId) throw notFound('person', subjectId);
        if (!mayReadSubject(subject, subjectId)) throw forbidden();
        return withPoints((state): PointsPerson => {
          const t = readTerm(chapterId, termId);
          const mine = t
            ? state.entries.filter((e) => e.subjectId === subjectId && e.termId === t.id)
            : [];
          const official = mine.filter((e) => e.multiplier === 2);
          return {
            subjectId,
            displayName: subjectDisplay(subjectId),
            chapterId,
            term: termJson(t),
            total: sum(mine),
            officialBase: official.reduce(
              (n, e) => n + (e.kind === 'reversal' ? -e.basePoints : e.basePoints),
              0,
            ),
            official: sum(official),
            unofficial: sum(mine.filter((e) => e.multiplier === 1)),
            cycles: cycleTotals(state, (e) => mine.includes(e)),
            entries: [...mine]
              .sort(
                (a, b) =>
                  b.activityDate.localeCompare(a.activityDate) ||
                  b.createdAt.localeCompare(a.createdAt),
              )
              .map((e) => entryJson(state, e)),
          };
        });
      }),

    chapterTerms: (chapterId) =>
      mockCall(() => {
        const subject = requireSubject();
        pointsCaller(subject);
        chapterOr404(chapterId);
        if (!isChapterReader(subject, chapterId)) throw forbidden();
        return withPoints((state) => mcTerms(chapterId).map((t) => termSummary(state, t)));
      }),

    nationalOverview: () =>
      mockCall(() => {
        const subject = requireSubject();
        pointsCaller(subject);
        if (!(isNationalReader(subject) || isPointsAdmin(subject))) {
          throw forbidden();
        }
        return withPoints((state): PointsNationalRow[] =>
          db
            .list('chapters')
            .sort((a, b) => a.name.en.localeCompare(b.name.en))
            .map((c) => {
              const t = termOn(c.id, today());
              const s = t ? termSummary(state, t) : null;
              return {
                chapterId: c.id,
                chapterName: c.name,
                termId: s?.id ?? null,
                total: s?.total ?? 0,
                averagePerBrother: s?.averagePerBrother ?? null,
                officialAttendanceRate: s?.officialAttendanceRate ?? null,
                executionAverage: s?.executionAverage ?? null,
              };
            }),
        );
      }),

    myRole: (chapterId) =>
      mockCall((): PointsMyRole => {
        const subject = requireSubject();
        pointsCaller(subject);
        chapterOr404(chapterId);
        return {
          chapterId,
          capacities: capacitiesAt(subject, chapterId),
          isChairman: isChairman(subject, chapterId),
          isSysadmin: isPointsAdmin(subject),
        };
      }),

    console: (chapterId) =>
      mockCall(() => {
        const subject = requireSubject();
        pointsCaller(subject);
        officerOr403(subject, chapterId);
        return withPoints((state) => consoleJson(state, subject, chapterId));
      }),

    suggestions: (chapterId) =>
      mockCall(() => {
        const subject = requireSubject();
        pointsCaller(subject);
        officerOr403(subject, chapterId);
        return withPoints((state): PointsSuggestion[] => {
          const from = new Date(clock.now().getTime() - 60 * 86_400_000).toISOString();
          const now = clock.nowIso();
          const out: Array<PointsSuggestion & { d: ISODate }> = [];
          for (const e of db.find(
            'events',
            (x) =>
              x.chapterId === chapterId &&
              x.status === 'published' &&
              x.endsAt >= from &&
              x.endsAt <= now,
          )) {
            const on = sofiaDay(e.startsAt);
            const en = e.translations.en?.title ?? '';
            const bg = e.translations.bg?.title ?? '';
            const title = { en: en || bg, bg: bg || en };
            const organiser = subjectOfUser(e.organizerId);
            if (
              scorable(organiser, chapterId) &&
              !state.entries.some(
                (x) =>
                  x.subjectId === organiser &&
                  x.categoryCode === 'organise_event' &&
                  x.activityDate === on &&
                  x.kind === 'award',
              )
            ) {
              out.push({
                d: on,
                kind: 'organiser',
                subjectId: organiser,
                displayName: subjectDisplay(organiser),
                categoryCode: 'organise_event',
                activityDate: on,
                title,
                refId: e.id,
              });
            }
            const effective = eventEffective(state, e);
            if (
              effective !== 'none' &&
              !db.find('attendance', (a) => a.eventId === e.id).length &&
              !db.find('minutes', (m) => m.eventId === e.id && m.status === 'approved').length
            ) {
              out.push({
                d: on,
                kind: 'no_sheet',
                subjectId: null,
                displayName: null,
                categoryCode: effective as PointsSuggestion['categoryCode'],
                activityDate: on,
                title,
                refId: e.id,
              });
            }
          }
          return out
            .sort((a, b) => b.d.localeCompare(a.d))
            .map((s) => ({
              kind: s.kind,
              subjectId: s.subjectId,
              displayName: s.displayName,
              categoryCode: s.categoryCode,
              activityDate: s.activityDate,
              title: s.title,
              refId: s.refId,
            }));
        });
      }),

    record: (input) =>
      mockCall(() => {
        const subject = requireSubject();
        pointsCaller(subject);
        const chapterId = subjectChapterOr404(input.subjectId);
        const caps = capacitiesAt(subject, chapterId);
        if (caps.length === 0) throw forbidden('pointsDb.errors.notOfficer');
        if (isSelf(subject.userId, input.subjectId)) {
          throw forbidden('pointsDb.errors.selfAction', 'self_action');
        }
        return withPoints((state) => {
          const c = category(state, input.categoryCode);
          if (!c || !c.active || c.code === 'exceptional' || c.code === 'discretion') {
            throw invalid('categoryCode', 'pointsDb.errors.categoryNotRecorded');
          }
          const on = checkActivityDate(input.activityDate);
          const reason = checkReason(input.reason);
          const t = termFor(input.subjectId, chapterId, on);
          if (monthClosed(state, chapterId, pointsMonthOf(on))) {
            throw conflict('pointsDb.errors.monthClosed');
          }
          if (
            state.entries.some(
              (x) =>
                x.subjectId === input.subjectId &&
                x.categoryCode === input.categoryCode &&
                x.activityDate === on &&
                x.kind === 'award' &&
                ['recorded', 'minutes', 'attendance', 'after_close'].includes(x.source) &&
                !isReversed(state, x.id),
            )
          ) {
            throw conflict('pointsDb.errors.alreadyRecorded');
          }
          const e = writeEntry(state, {
            subjectId: input.subjectId,
            chapterId,
            term: t,
            categoryCode: input.categoryCode,
            activityDate: on,
            kind: 'award',
            source: 'recorded',
            reason,
            actorId: subject.userId,
            capacity: caps[0] ?? null,
          });
          audit(
            subject,
            'points.recorded',
            'points_entry',
            e.id,
            chapterId,
            'pointsDb.audit.recorded',
            {
              entryId: e.id,
              category: input.categoryCode,
              points: e.points,
              capacity: caps[0] ?? null,
            },
          );
          return entryJson(state, e);
        });
      }),

    awardDiscretion: (input) =>
      mockCall(() => {
        const subject = requireSubject();
        pointsCaller(subject);
        const chapterId = subjectChapterOr404(input.subjectId);
        if (!capacitiesAt(subject, chapterId).includes('mc'))
          throw forbidden('pointsDb.errors.notMc');
        if (isSelf(subject.userId, input.subjectId)) {
          throw forbidden('pointsDb.errors.selfAction', 'self_action');
        }
        if (!Number.isInteger(input.points) || input.points < 1 || input.points > 30) {
          throw new ValidationError(
            { points: 'pointsDb.errors.outOfRange' },
            'pointsDb.errors.outOfRange',
          );
        }
        return withPoints((state) => {
          const on = checkActivityDate(input.activityDate);
          const reason = checkReason(input.reason);
          const t = termFor(input.subjectId, chapterId, on);
          if (monthClosed(state, chapterId, pointsMonthOf(on))) {
            throw conflict('pointsDb.errors.monthClosed');
          }
          const e = writeEntry(state, {
            subjectId: input.subjectId,
            chapterId,
            term: t,
            categoryCode: 'discretion',
            activityDate: on,
            kind: 'award',
            source: 'discretion',
            reason,
            actorId: subject.userId,
            capacity: 'mc',
            points: input.points,
          });
          audit(
            subject,
            'points.discretion_awarded',
            'points_entry',
            e.id,
            chapterId,
            'pointsDb.audit.discretionAwarded',
            {
              entryId: e.id,
              points: e.points,
            },
          );
          return entryJson(state, e);
        });
      }),

    reverse: (entryId, reason) =>
      mockCall(() => {
        const subject = requireSubject();
        pointsCaller(subject);
        return withPoints((state) => {
          const o = state.entries.find((x) => x.id === entryId);
          const caps = o ? capacitiesAt(subject, o.chapterId) : [];
          if (!o || caps.length === 0) throw notFound('points_entry', entryId);
          if (isSelf(subject.userId, o.subjectId)) {
            throw forbidden('pointsDb.errors.selfAction', 'self_action');
          }
          const why = checkReason(reason);
          if (o.kind !== 'award') throw conflict('pointsDb.errors.invalidReversal');
          if (isReversed(state, o.id)) throw conflict('pointsDb.errors.alreadyReversed');
          if (monthClosed(state, o.chapterId, o.bookedMonth))
            throw conflict('pointsDb.errors.monthClosed');
          const term = mcTerms(o.chapterId).find((t) => t.id === o.termId);
          if (!term) throw notFound('points_entry', entryId);
          const e = writeEntry(state, {
            subjectId: o.subjectId,
            chapterId: o.chapterId,
            term,
            categoryCode: o.categoryCode,
            activityDate: o.activityDate,
            kind: 'reversal',
            reversesId: o.id,
            source: 'recorded',
            reason: why,
            actorId: subject.userId,
            capacity: caps[0] ?? null,
          });
          audit(
            subject,
            'points.reversed',
            'points_entry',
            e.id,
            o.chapterId,
            'pointsDb.audit.reversed',
            {
              entryId: e.id,
              reverses: o.id,
              points: o.points,
            },
          );
          return entryJson(state, e);
        });
      }),

    proposals: (chapterId) =>
      mockCall(() => {
        const subject = requireSubject();
        pointsCaller(subject);
        officerOr403(subject, chapterId);
        return withPoints((state) =>
          state.proposals
            .filter((p) => p.chapterId === chapterId)
            .sort(
              (a, b) =>
                Number(proposalLive(b) === 'open') - Number(proposalLive(a) === 'open') ||
                b.createdAt.localeCompare(a.createdAt),
            )
            .slice(0, 200)
            .map((p) => proposalJson(state, p, subject)),
        );
      }),

    propose: (input) =>
      mockCall(() => {
        const subject = requireSubject();
        pointsCaller(subject);
        return withPoints((state) => {
          const reversed = input.reversesId
            ? state.entries.find((x) => x.id === input.reversesId)
            : undefined;
          const chapterId = subjectChapter(reversed?.subjectId ?? input.subjectId);
          const caps = chapterId ? capacitiesAt(subject, chapterId) : [];
          const p = proposalFrom(state, input, subject, caps[0], false);
          state.proposals.push(p);
          const seat = mySeat(state, p, subject);
          if (seat) {
            state.votes.push({
              proposalId: p.id,
              seat: seat.seat,
              capacity: seat.capacity,
              userId: subject.userId,
              vote: 'approve',
              reason: null,
              votedAt: clock.nowIso(),
            });
            p.proposerCapacity = seat.seat;
          }
          audit(
            subject,
            'points.proposal_opened',
            'points_proposal',
            p.id,
            p.chapterId,
            'pointsDb.audit.proposalOpened',
            {
              proposalId: p.id,
              kind: p.kind,
              points: p.points,
            },
          );
          const recipients = [
            ...new Set([
              ...SEATS.flatMap((s) => seatHolders(p.chapterId, s)),
              ...chairmenOf(p.chapterId),
            ]),
          ].filter((u) => u !== subject.userId && !isSelf(u, p.subjectId));
          notifyUsers(recipients, {
            category: 'approvals',
            title: msg('pointsDb.notifications.proposalOpened.title'),
            body: msg('pointsDb.notifications.proposalOpened.body'),
            link: { to: MANAGE_LINK('proposals'), entityType: 'points_proposal', entityId: p.id },
            actorId: subject.userId,
          });
          return proposalJson(state, p, subject);
        });
      }),

    vote: (proposalId, vote, options) =>
      mockCall(() => {
        const subject = requireSubject();
        pointsCaller(subject);
        return withPoints((state) => {
          const p = state.proposals.find((x) => x.id === proposalId);
          if (!p || !isOfficerReader(subject, p.chapterId))
            throw notFound('points_proposal', proposalId);
          if (isSelf(subject.userId, p.subjectId)) {
            throw forbidden('pointsDb.errors.selfAction', 'self_action');
          }
          if (vote !== 'approve' && vote !== 'reject')
            throw invalid('vote', 'validation.selectOption');
          if (proposalLive(p) !== 'open') throw conflict('pointsDb.errors.proposalClosed');
          if (votesOf(state, p.id).some((v) => v.userId === subject.userId)) {
            throw conflict('pointsDb.errors.alreadyVoted');
          }
          let seat: PointsCapacity;
          let capacity: PointsVoteCapacity;
          let reason: string | null = null;
          if (options?.seat) {
            if (!isPointsAdmin(subject)) throw forbidden();
            if (
              votesOf(state, p.id).some((v) => v.seat === options.seat) ||
              seatNeeds(state, p, options.seat) === 'holder'
            ) {
              throw conflict('pointsDb.errors.vacantOffice');
            }
            reason = checkReason(options.reason);
            seat = options.seat;
            capacity = 'sysadmin';
          } else {
            const mine = mySeat(state, p, subject);
            if (!mine) {
              if (
                capacitiesAt(subject, p.chapterId).length > 0 ||
                isChairman(subject, p.chapterId)
              ) {
                throw conflict('pointsDb.errors.alreadyVoted');
              }
              throw forbidden('pointsDb.errors.notOfficer');
            }
            seat = mine.seat;
            capacity = mine.capacity;
          }
          state.votes.push({
            proposalId: p.id,
            seat,
            capacity,
            userId: subject.userId,
            vote,
            reason,
            votedAt: clock.nowIso(),
          });
          audit(
            subject,
            'points.proposal_voted',
            'points_proposal',
            p.id,
            p.chapterId,
            'pointsDb.audit.proposalVoted',
            {
              proposalId: p.id,
              seat,
              capacity,
              vote,
            },
          );
          settle(state, p, subject);
          return proposalJson(state, p, subject);
        });
      }),

    withdraw: (proposalId) =>
      mockCall(() => {
        const subject = requireSubject();
        pointsCaller(subject);
        return withPoints((state) => {
          const p = state.proposals.find((x) => x.id === proposalId);
          if (!p || !isOfficerReader(subject, p.chapterId))
            throw notFound('points_proposal', proposalId);
          if (p.proposedBy !== subject.userId) throw forbidden();
          if (proposalLive(p) !== 'open') throw conflict('pointsDb.errors.proposalClosed');
          p.state = 'withdrawn';
          p.decidedAt = clock.nowIso();
          audit(
            subject,
            'points.proposal_withdrawn',
            'points_proposal',
            p.id,
            p.chapterId,
            'pointsDb.audit.proposalWithdrawn',
            {
              proposalId: p.id,
            },
          );
          return proposalJson(state, p, subject);
        });
      }),

    closeMonth: (chapterId, month) =>
      mockCall(() => {
        const subject = requireSubject();
        pointsCaller(subject);
        chapterOr404(chapterId);
        if (!capacitiesAt(subject, chapterId).includes('mc'))
          throw forbidden('pointsDb.errors.notMc');
        return withPoints((state) => {
          const t = termOn(chapterId, today());
          const m = pointsMonthOf(month);
          if (!t || m !== month || !closable(state, chapterId, m, t)) {
            throw conflict('pointsDb.errors.notClosable');
          }
          state.closes.push({
            chapterId,
            month: m,
            closedAt: clock.nowIso(),
            closedBy: subject.userId,
          });
          audit(
            subject,
            'points.month_closed',
            'chapter',
            chapterId,
            chapterId,
            'pointsDb.audit.monthClosed',
            {
              month: m,
            },
          );
          notifyUsers(
            (['sc', 'jc', 'scribe'] as const)
              .flatMap((s) => seatHolders(chapterId, s))
              .filter((u) => u !== subject.userId),
            {
              category: 'chapter',
              title: msg('pointsDb.notifications.monthClosed.title', { month: m.slice(0, 7) }),
              body: msg('pointsDb.notifications.monthClosed.body'),
              link: { to: MANAGE_LINK('close'), entityType: 'chapter', entityId: chapterId },
              actorId: subject.userId,
            },
          );
          return consoleJson(state, subject, chapterId);
        });
      }),

    adminApply: (input) =>
      mockCall(() => {
        const subject = requireSubject();
        pointsCaller(subject);
        if (!isPointsAdmin(subject)) throw forbidden();
        return withPoints((state) => {
          const p = proposalFrom(state, input, subject, 'mc', true);
          if (p.kind === 'exceptional') throw conflict('pointsDb.errors.monthOpen');
          const e = applyProposal(state, p, subject.userId, 'sysadmin', null);
          audit(
            subject,
            'points.after_close_applied',
            'points_entry',
            e.id,
            p.chapterId,
            'pointsDb.audit.afterCloseApplied',
            {
              entryId: e.id,
              kind: e.kind,
              points: e.points,
              month: e.bookedMonth,
            },
          );
          return entryJson(state, e);
        });
      }),

    inactive: (chapterId) =>
      mockCall(() => {
        const subject = requireSubject();
        pointsCaller(subject);
        officerOr403(subject, chapterId);
        return withPoints((state): PointsInactiveRow[] => {
          const d = today();
          const from = addDays(d, -POINTS_INACTIVE_DAYS);
          return brothersOf(chapterId)
            .filter((s) => {
              const inWindow = presence(s).filter((r) => r.on > from && r.on <= d);
              if (inWindow.some((r) => r.status === 'present')) return false;
              if (inWindow.length > 0 && inWindow.every((r) => r.status === 'excused'))
                return false;
              if ((memberSince(s) ?? d) > from) return false;
              return !state.contacts.some(
                (c) =>
                  c.chapterId === chapterId &&
                  c.subjectId === s &&
                  c.contactedOn > addDays(d, -POINTS_CONTACTED_DAYS),
              );
            })
            .sort(byName)
            .map((s) => {
              const present = presence(s)
                .filter((r) => r.status === 'present')
                .map((r) => r.on)
                .sort();
              return {
                subjectId: s,
                displayName: subjectDisplay(s),
                lastPresent: present.at(-1) ?? null,
              };
            });
        });
      }),

    markContacted: (subjectId) =>
      mockCall(() => {
        const subject = requireSubject();
        pointsCaller(subject);
        const chapterId = subjectChapterOr404(subjectId);
        officerOr403(subject, chapterId);
        withPoints((state) => {
          state.contacts.push({
            chapterId,
            subjectId,
            contactedOn: today(),
            contactedBy: subject.userId,
          });
          audit(
            subject,
            'points.inactive_contacted',
            'chapter',
            chapterId,
            chapterId,
            'pointsDb.audit.inactiveContacted',
            {
              subjectId,
            },
          );
        });
      }),

    weekPlan: (chapterId, weekStart) =>
      mockCall(() => {
        const subject = requireSubject();
        pointsCaller(subject);
        officerOr403(subject, chapterId);
        if (!isMonday(weekStart)) throw invalid('weekStart', 'pointsDb.errors.notMonday');
        return planJson(loadPoints(), chapterId, weekStart);
      }),

    setWeekPlan: (chapterId, weekStart, tactics: PointsTactic[]) =>
      mockCall(() => {
        const subject = requireSubject();
        pointsCaller(subject);
        chapterOr404(chapterId);
        if (!capacitiesAt(subject, chapterId).includes('mc'))
          throw forbidden('pointsDb.errors.notMc');
        if (!isMonday(weekStart)) throw invalid('weekStart', 'pointsDb.errors.notMonday');
        if (!validTactics(tactics)) throw invalid('tactics', 'pointsDb.errors.invalidTactics');
        return withPoints((state) => {
          const t = termOn(chapterId, weekStart);
          if (!t) throw conflict('pointsDb.errors.termMissing');
          const plan = planJson(state, chapterId, weekStart);
          const existing = state.plans.find(
            (p) => p.chapterId === chapterId && p.weekStart === weekStart,
          );
          if (!plan.editable) {
            const strip = (list: readonly PointsTactic[]) =>
              JSON.stringify(list.map(({ id, text }) => ({ id, text })));
            if (!plan.doneEditable || strip(tactics) !== strip(existing?.tactics ?? [])) {
              throw conflict('pointsDb.errors.planLocked');
            }
          }
          state.plans = [
            ...state.plans.filter((p) => !(p.chapterId === chapterId && p.weekStart === weekStart)),
            {
              chapterId,
              termId: t.id,
              weekStart,
              tactics: tactics.map((x) => ({ ...x })),
              updatedBy: subject.userId,
              updatedAt: clock.nowIso(),
            },
          ];
          audit(
            subject,
            'points.plan_updated',
            'points_plan',
            `${chapterId}:${weekStart}`,
            chapterId,
            'pointsDb.audit.planUpdated',
            {
              weekStart,
              planned: tactics.length,
              done: tactics.filter((x) => x.done).length,
            },
          );
          return planJson(state, chapterId, weekStart);
        });
      }),

    cycles: (chapterId) =>
      mockCall(() => {
        const subject = requireSubject();
        pointsCaller(subject);
        chapterOr404(chapterId);
        if (!isChapterReader(subject, chapterId)) throw forbidden();
        return withPoints((state): PointsCycles => {
          const t = readTerm(chapterId, null);
          if (!t) return { chapterId, term: null, weeks: [], cycles: [] };
          return {
            chapterId,
            term: termHeader(t),
            weeks: state.plans
              .filter((p) => p.termId === t.id)
              .sort((a, b) => a.weekStart.localeCompare(b.weekStart))
              .map((p) => ({
                weekStart: p.weekStart,
                cycle: pointsCycle(t.startsOn, p.weekStart),
                week: pointsCycleWeek(t.startsOn, p.weekStart),
                score: planScore(p.tactics),
              })),
            cycles: [1, 2, 3, 4].map((c) => ({
              cycle: c,
              executionAverage: executionAverage(
                state,
                chapterId,
                addDays(t.startsOn, (c - 1) * 91),
                addDays(t.startsOn, c * 91 - 1),
              ),
              total: sum(state.entries.filter((e) => e.termId === t.id && e.cycle === c)),
            })),
          };
        });
      }),

    leadLag: (chapterId) =>
      mockCall(() => {
        const subject = requireSubject();
        pointsCaller(subject);
        officerOr403(subject, chapterId);
        return withPoints((state): PointsLeadLag => {
          const t = readTerm(chapterId, null);
          if (!t) return { chapterId, cycle: null, current: EMPTY_VALUES, previous: null };
          const last = termLastDay(t);
          const cycle = pointsCycle(t.startsOn, today() < last ? today() : last);
          return {
            chapterId,
            cycle,
            current: cycleValues(state, t, cycle),
            previous: cycle > 1 ? cycleValues(state, t, cycle - 1) : null,
          };
        });
      }),

    eventActivity: (eventId) =>
      mockCall(() => {
        pointsCaller(requireSubject());
        const e = db.get('events', eventId);
        if (!e) throw notFound('event', eventId);
        return eventActivityJson(loadPoints(), e);
      }),

    setEventActivity: (eventId, activity) =>
      mockCall(() => {
        const subject = requireSubject();
        pointsCaller(subject);
        const e = db.get('events', eventId);
        if (!e || !mayUpdateEvent(subject, e)) throw notFound('event', eventId);
        return withPoints((state) => {
          if (db.find('attendance', (a) => a.eventId === e.id).length > 0) {
            throw conflict('pointsDb.errors.activityLocked');
          }
          if (activity === null) delete state.eventActivity[e.id];
          else state.eventActivity[e.id] = activity;
          appendAudit(subject, {
            action: 'event.updated',
            entityType: 'event',
            entityId: e.id,
            chapterId: e.chapterId,
            summary: msg('messages.audit.eventUpdated'),
            metadata: { fields: ['pointsActivity'] },
          });
          return eventActivityJson(state, e);
        });
      }),
  };
}
