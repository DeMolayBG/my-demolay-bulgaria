import { DB_LIMITS } from './limits';
import type { Role } from './types/access';
import type { ID, ISODate } from './types/common';
import {
  OFFICE_CODES,
  type OfficeBasis,
  type OfficeCheck,
  type OfficeCode,
  type OfficeDefinition,
  type OfficeRecorder,
  type OfficeTerm,
  type OfficeTermState,
} from './types/offices';

/**
 * The office catalogue and the pure office rules (M2e.2). The literal list below is the same as the
 * SQL catalogue `app.offices` (band 94, between the `offices:begin` and `offices:end` markers of
 * `20260101940010_governance_tables.sql`, with the recorders of `20260101940090_governance_recorders_widen.sql`);
 * `offices.catalogue.test.ts` compares the two.
 * No React, no store: shared with the server later.
 */

// Owner, 2026-12-28 (20260101940090): the MC and the Chairman record every chapter office.
const ELECTED: readonly OfficeRecorder[] = [
  'scribe_from_minutes',
  'mc',
  'chairman',
  'scribe',
  'sc',
  'jc',
  'sysadmin',
];
const BY_LEADERS: readonly OfficeRecorder[] = ['mc', 'chairman', 'scribe', 'sc', 'jc', 'sysadmin'];
const BY_SYSADMIN: readonly OfficeRecorder[] = ['sysadmin'];

function chapterOffice(
  code: OfficeCode,
  stationNo: number | null,
  sortOrder: number,
  extra: Partial<OfficeDefinition> = {},
): OfficeDefinition {
  return {
    code,
    stationNo,
    level: 'chapter',
    grantsRole: null,
    recordedBy: BY_LEADERS,
    elected: false,
    ageRule: 'active_member',
    sortOrder,
    ...extra,
  };
}

/** The offices that may lead an obligatory day (guidance, 20260101985100): chapter offices and the Chairman. */
export function guideOfficeCodes(): OfficeCode[] {
  return OFFICES.filter((o) => o.level !== 'national').map((o) => o.code);
}

export const OFFICES: readonly OfficeDefinition[] = [
  chapterOffice('mc', 1, 1, { grantsRole: 'ch_mc', recordedBy: ELECTED, elected: true }),
  chapterOffice('sentinel', 2, 2),
  chapterOffice('sc', 3, 3, { recordedBy: ELECTED, elected: true }),
  chapterOffice('standard_bearer', 4, 4),
  chapterOffice('jc', 5, 5, { recordedBy: ELECTED, elected: true }),
  chapterOffice('almoner', 6, 6),
  chapterOffice('treasurer', 7, 7, {
    grantsRole: 'ch_treas',
    ageRule: 'any_member',
  }),
  chapterOffice('orator', 8, 8),
  chapterOffice('scribe', 9, 9, {
    grantsRole: 'ch_sec',
    ageRule: 'adult_or_advisor',
  }),
  chapterOffice('preceptor_1', 10, 10),
  chapterOffice('preceptor_2', 11, 11),
  chapterOffice('preceptor_3', 12, 12),
  chapterOffice('preceptor_4', 13, 13),
  chapterOffice('preceptor_5', 14, 14),
  chapterOffice('preceptor_6', 15, 15),
  chapterOffice('preceptor_7', 16, 16),
  chapterOffice('chaplain', 17, 17),
  chapterOffice('senior_deacon', 18, 18),
  chapterOffice('junior_deacon', 19, 19),
  chapterOffice('senior_steward', 20, 20),
  chapterOffice('junior_steward', 21, 21),
  chapterOffice('marshal', 22, 22),
  chapterOffice('organist', null, 23),
  {
    code: 'chairman',
    stationNo: null,
    level: 'advisory',
    grantsRole: 'ch_chairman',
    recordedBy: BY_SYSADMIN,
    elected: false,
    ageRule: 'adult_or_advisor',
    sortOrder: 24,
  },
  {
    code: 'nat_mc',
    stationNo: null,
    level: 'national',
    grantsRole: 'nat_mc',
    recordedBy: BY_SYSADMIN,
    elected: false,
    ageRule: 'active_member',
    sortOrder: 25,
  },
];

const BY_CODE = new Map(OFFICES.map((o) => [o.code, o]));

export function officeDefinition(code: OfficeCode): OfficeDefinition {
  const office = BY_CODE.get(code);
  if (!office) throw new Error(`Unknown office ${code}`);
  return office;
}

export function isOfficeCode(value: unknown): value is OfficeCode {
  return typeof value === 'string' && (OFFICE_CODES as readonly string[]).includes(value);
}

/** The five offices that carry access (they project a role). */
export const OFFICE_ACCESS: readonly OfficeCode[] = OFFICES.filter((o) => o.grantsRole).map(
  (o) => o.code,
);

/** The offices of the chapter Offices panel: the 23 chapter offices and the Chairman, in order. */
export const CHAPTER_PANEL_OFFICES: readonly OfficeCode[] = OFFICES.filter(
  (o) => o.level !== 'national',
).map((o) => o.code);

/** The 22 stations of the Протокол plus the Organist, in template order (minutes, M2e.3). */
export const STATION_OFFICES: readonly OfficeCode[] = OFFICES.filter(
  (o) => o.level === 'chapter',
).map((o) => o.code);

/** The capacities that may record the office. */
export function recordersOf(code: OfficeCode): readonly OfficeRecorder[] {
  return officeDefinition(code).recordedBy;
}

/** The minutes decision that records the office: elected for the MC, SC and JC, appointed otherwise. */
export function officeDecisionKind(code: OfficeCode): 'elected' | 'appointed' {
  return officeDefinition(code).elected ? 'elected' : 'appointed';
}

/** Exactly one year: the start plus one year minus one day (the SQL check). */
export function termEnd(start: ISODate): ISODate {
  const [y, m, d] = start.split('-').map(Number) as [number, number, number];
  // Postgres clamps to the month's last day ('2024-02-29' + 1 year = '2025-02-28'), then minus a day.
  const lastDay = new Date(Date.UTC(y + 1, m, 0)).getUTCDate();
  return isoDay(new Date(Date.UTC(y + 1, m - 1, Math.min(d, lastDay) - 1)));
}

function isoDay(date: Date): ISODate {
  return date.toISOString().slice(0, 10);
}

/** Adds days to a calendar date (negative to go back). */
export function addDays(day: ISODate, days: number): ISODate {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return isoDay(new Date(Date.UTC(y, m - 1, d + days)));
}

/** Derived, never stored: ended (closed), holding over (open after the end, 317.8) or current. */
export function officeTermState(
  term: Pick<OfficeTerm, 'closedOn' | 'endsOn'>,
  today: ISODate,
): OfficeTermState {
  if (term.closedOn) return 'ended';
  return today > term.endsOn ? 'holding_over' : 'current';
}

/** Who asks to record, as the recorder rule sees them (the client copy is display only). */
export interface OfficeRecordSubject {
  userId: ID;
  /** `office.record` at the target chapter (national for `nat_mc`). */
  canRecordHere: boolean;
  /** `office.record` anywhere. */
  canRecordAnywhere: boolean;
  /** `office.record` at system scope. */
  isSysadmin: boolean;
  /** A sysadmin or the Executive Officer: may end an elected chapter office early (owner 2026-12-28). */
  mayEndElected: boolean;
  /** The capacities held at the target chapter: mc, chairman, scribe_from_minutes. */
  capacities: readonly OfficeRecorder[];
}

export interface OfficeRecordRequest {
  officeCode: OfficeCode;
  chapterId: ID | null;
  /** True when the person recorded is the actor (by account or a claimed registry record). */
  isSelf: boolean;
  basis: OfficeBasis;
  /** Whether approved minutes of the chapter hold a decision of the right kind for this office and person. */
  minutesDecide: (kinds: readonly ('elected' | 'appointed')[]) => boolean;
  /** The gap-answer path (M2e.5, rule 6): the Chairman and the MC may record any chapter office. */
  viaGap?: boolean;
}

function intersects<T>(a: readonly T[], b: readonly T[]): boolean {
  return a.some((x) => b.includes(x));
}

/**
 * Rule 1, the recorder rule, in the SQL order: missing_permission, scope_not_covered,
 * office_not_recordable, self_action, minutes_required.
 */
export function canRecordOffice(
  subject: OfficeRecordSubject,
  input: OfficeRecordRequest,
): OfficeCheck {
  const deny = (reason: OfficeCheck['reason']): OfficeCheck => ({ allowed: false, reason });
  const office = officeDefinition(input.officeCode);
  if (!subject.canRecordHere) {
    return deny(subject.canRecordAnywhere ? 'scope_not_covered' : 'missing_permission');
  }
  if (subject.isSysadmin) return { allowed: true, reason: null };
  const sysadminOnly = office.recordedBy.length === 1 && office.recordedBy[0] === 'sysadmin';
  if (sysadminOnly || input.chapterId === null) return deny('office_not_recordable');
  const caps = subject.capacities;
  if (input.viaGap) {
    const leader = office.level === 'chapter' && intersects(caps, ['mc', 'chairman'] as const);
    if (!intersects(caps, office.recordedBy) && !leader) return deny('office_not_recordable');
  } else if (!intersects(caps, office.recordedBy)) {
    return deny('office_not_recordable');
  }
  if (office.grantsRole && input.isSelf) return deny('self_action');
  if (input.viaGap && input.basis === 'gap_answer') return { allowed: true, reason: null };
  if (input.basis !== 'minutes') return deny('minutes_required');
  // the decision kind follows the office (20260101940090), whichever capacity records it
  const kinds = [officeDecisionKind(input.officeCode)];
  if (!input.minutesDecide(kinds)) return deny('minutes_required');
  return { allowed: true, reason: null };
}

/** Eligibility refusals of rule 2 (`internal.office_person_ok`). */
export const OFFICE_INELIGIBLE = [
  'not_found',
  'other_chapter',
  'inactive',
  'parent',
  'not_active_member',
  'not_adult_or_advisor',
  'not_advisor',
] as const;
export type OfficeIneligible = (typeof OFFICE_INELIGIBLE)[number];

export interface OfficeCandidate {
  chapterId: ID | null;
  /** 'active' or 'pending' may hold an office; anything else is refused. */
  status: string | null;
  /** 'active', 'senior', 'advisor' or 'parent' (the registry may carry others). */
  memberType: string;
  age: number | null;
}

/** Rule 2: null when the person may hold the office at the chapter, else the reason. */
export function officePersonOk(
  code: OfficeCode,
  chapterId: ID | null,
  person: OfficeCandidate | null,
): OfficeIneligible | null {
  if (!person) return 'not_found';
  const office = officeDefinition(code);
  if (chapterId !== null && person.chapterId !== chapterId) return 'other_chapter';
  if (person.status !== 'active' && person.status !== 'pending') return 'inactive';
  if (person.memberType === 'parent') return 'parent';
  if (code === 'chairman') return person.memberType === 'advisor' ? null : 'not_advisor';
  if (office.ageRule === 'active_member' && person.memberType !== 'active') {
    return 'not_active_member';
  }
  if (
    office.ageRule === 'adult_or_advisor' &&
    !(
      person.memberType === 'senior' ||
      person.memberType === 'advisor' ||
      (person.memberType === 'active' && (person.age ?? 0) >= DB_LIMITS.ADULT_AGE)
    )
  ) {
    return 'not_adult_or_advisor';
  }
  return null;
}

/**
 * The capacities that open roles and open office terms at the chapter give
 * (`internal.office_capacities`, 20260101940090): the MC, the Chairman, the Scribe (also from
 * minutes), the SC and the JC.
 */
export function capacitiesFromRoles(
  roles: readonly Role[],
  heldOffices: readonly OfficeCode[] = [],
): OfficeRecorder[] {
  const caps: OfficeRecorder[] = [];
  if (roles.includes('ch_mc') || heldOffices.includes('mc')) caps.push('mc');
  if (roles.includes('ch_chairman')) caps.push('chairman');
  if (roles.includes('ch_sec') || heldOffices.includes('scribe'))
    caps.push('scribe_from_minutes', 'scribe');
  if (roles.includes('ch_sc') || heldOffices.includes('sc')) caps.push('sc');
  if (roles.includes('ch_jc') || heldOffices.includes('jc')) caps.push('jc');
  return caps;
}
