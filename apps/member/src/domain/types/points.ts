import type { ID, ISODate, ISODateTime, LocalizedText } from './common';

/**
 * Brothers' points (M2k, owner rules of 2026-12-28). SQL (band 99, `20260101995NNN`) is the source of
 * truth; the mock repeats every rule with the same error keys. Scoring is open: every member of the
 * chapter sees every brother's points and how he earned them, reasons included. Only active members
 * are scored; donations of money, time or resources, posts, comments, read confirmations and dues
 * never are. The whole feature is switched off until a system administrator turns on
 * `points_enabled` (after the privacy notice describes it).
 *
 * A brother is keyed by his **subject id**: his registry record (`person_records.id`) when he has one,
 * otherwise his account (`members.user_id`), as the dues ledger does (`subject_key`).
 */

/** The activity catalogue of the board document, without donations (owner answer Q4). */
export const POINTS_ACTIVITY_CODES = [
  'ritual',
  'national_event',
  'rehearsal',
  'sports',
  'mason_meeting',
  'informal_event',
  'brotherly_dinner',
  'organise_event',
  'project',
  'logistics',
  'presentation',
  'training',
  'training_material',
  'mentoring',
  'candidate_prep',
  'brotherly_support',
  'positive_image',
] as const;
export type PointsActivityCode = (typeof POINTS_ACTIVITY_CODES)[number];
/** `discretion` (the MC's own awards) and `exceptional` (the four-way credits) are catalogue rows that never show in the activity list. */
export type PointsCategoryCode = PointsActivityCode | 'discretion' | 'exceptional';

/** The values of an event's "points for attendance" field (`events.points_activity`). */
export const POINTS_EVENT_ACTIVITIES = [
  'ritual',
  'rehearsal',
  'sports',
  'mason_meeting',
  'informal_event',
  'brotherly_dinner',
  'training',
  'none',
] as const;
export type PointsEventActivity = (typeof POINTS_EVENT_ACTIVITIES)[number];

export const POINTS_SOURCES = [
  'minutes',
  'attendance',
  'recorded',
  'discretion',
  'exceptional',
  'after_close',
  'system',
] as const;
export type PointsSource = (typeof POINTS_SOURCES)[number];

/** The four officers who run the points. */
export const POINTS_CAPACITIES = ['mc', 'sc', 'jc', 'scribe'] as const;
export type PointsCapacity = (typeof POINTS_CAPACITIES)[number];
/** Who may vote in a capacity: the four, the Chairman in a concerned officer's place, a sysadmin for a vacant one. */
export type PointsVoteCapacity = PointsCapacity | 'chairman' | 'sysadmin';

export interface PointsCategory {
  code: PointsCategoryCode;
  name: LocalizedText;
  basePoints: number;
  official: boolean;
  /** `auto`: from attendance (minutes or sheets); `recorded`: an officer records it. */
  source: 'auto' | 'recorded';
  sortOrder: number;
  active: boolean;
}

/** The feature switch (`points_status`). */
export interface PointsStatus {
  enabled: boolean;
}

/** An MC term: the scoring period. */
export interface PointsTerm {
  id: ID;
  chapterId: ID;
  mcName: LocalizedText | null;
  startsOn: ISODate;
  endsOn: ISODate;
  closedOn: ISODate | null;
  /** The term covering today (open, or holding over until a successor). */
  current: boolean;
}

/** The term header of the chapter table: the current cycle and week (null outside the term). */
export interface PointsTermHeader extends PointsTerm {
  cycle: number | null;
  week: number | null;
}

export interface PointsChapterRow {
  subjectId: ID;
  displayName: LocalizedText;
  total: number;
  official: number;
  unofficial: number;
  /** Net entries per category code (awards minus reversals). */
  byCategory: Partial<Record<PointsCategoryCode, number>>;
}

/** `points_chapter_table`: rows ordered by name; never ranked, never ascending by points. */
export interface PointsChapterTable {
  chapterId: ID;
  term: PointsTermHeader | null;
  chapterTotal: number;
  rows: PointsChapterRow[];
}

export interface PointsEntry {
  id: ID;
  kind: 'award' | 'reversal';
  categoryCode: PointsCategoryCode;
  activityDate: ISODate;
  bookedMonth: ISODate;
  cycle: number;
  basePoints: number;
  multiplier: 1 | 2;
  points: number;
  source: PointsSource;
  /** The office of the officer who gave a manual entry, never his name; null for automatic rows. */
  giverCapacity: PointsVoteCapacity | null;
  /** Open to every reader of the page (owner answer Q10). */
  reason: string | null;
  reversesId: ID | null;
  /** True when a later reversal cancels this award. */
  reversed: boolean;
  createdAt: ISODateTime;
}

/** `points_person`. */
export interface PointsPerson {
  subjectId: ID;
  displayName: LocalizedText;
  chapterId: ID;
  term: PointsTerm | null;
  total: number;
  /** Official points before the ×2: the formula reads "official × 2 + unofficial". */
  officialBase: number;
  official: number;
  unofficial: number;
  cycles: [number, number, number, number];
  entries: PointsEntry[];
}

/** `points_chapter_terms`: one card per MC term, "a reflection of the MC's work". */
export interface PointsTermSummary extends PointsTerm {
  total: number;
  scoredBrothers: number;
  averagePerBrother: number | null;
  /** present ÷ eligible on official events, 0 to 1; null when nothing was eligible. */
  officialAttendanceRate: number | null;
  cycles: [number, number, number, number];
  /** The average weekly execution score of planned weeks, 0 to 1; null when nothing was planned. */
  executionAverage: number | null;
}

/** `points_national_overview`: per chapter, no brother's name. */
export interface PointsNationalRow {
  chapterId: ID;
  chapterName: LocalizedText;
  termId: ID | null;
  total: number;
  averagePerBrother: number | null;
  officialAttendanceRate: number | null;
  executionAverage: number | null;
}

/** A brother as the officers' picker lists him. */
export interface PointsBrother {
  subjectId: ID;
  displayName: LocalizedText;
  /** The capacities he holds himself (a credit for him needs the Chairman in that seat). */
  capacities: PointsCapacity[];
}

export type PointsMonthState = 'open' | 'closed' | 'future';

export interface PointsMonth {
  month: ISODate;
  state: PointsMonthState;
  closedAt: ISODateTime | null;
  entries: number;
  brothers: number;
  total: number;
  /** The month may be closed now by the MC (ended, and the previous month closed). */
  closable: boolean;
}

export interface PointsGiverRow {
  month: ISODate;
  capacity: PointsVoteCapacity;
  source: PointsSource;
  entries: number;
  points: number;
}

/** `points_console`: what the caller may do at the chapter, and the data of the console tabs. */
/** The caller's own role in a chapter's points (`points_my_role`); empty for a plain brother. */
export interface PointsMyRole {
  chapterId: ID;
  capacities: PointsCapacity[];
  isChairman: boolean;
  isSysadmin: boolean;
}

export interface PointsConsole {
  chapterId: ID;
  capacities: PointsCapacity[];
  isChairman: boolean;
  isSysadmin: boolean;
  term: PointsTermHeader | null;
  brothers: PointsBrother[];
  months: PointsMonth[];
  awardsByGiver: PointsGiverRow[];
  /** The office seats with nobody in them (a proposal waits for a sysadmin there). */
  vacant: PointsCapacity[];
}

export interface PointsSuggestion {
  kind: 'organiser' | 'library' | 'no_sheet';
  subjectId: ID | null;
  displayName: LocalizedText | null;
  categoryCode: PointsActivityCode;
  activityDate: ISODate;
  title: LocalizedText;
  refId: ID;
}

export type PointsProposalState = 'open' | 'approved' | 'rejected' | 'withdrawn' | 'expired';

export interface PointsVote {
  capacity: PointsVoteCapacity;
  /** The seat the vote fills (`mc`, `sc`, `jc` or `scribe`). */
  seat: PointsCapacity;
  vote: 'approve' | 'reject';
  votedAt: ISODateTime;
}

export interface PointsProposal {
  id: ID;
  chapterId: ID;
  subjectId: ID;
  displayName: LocalizedText;
  /** `exceptional`, or an after-close change: a catalogue award or a reversal of an entry. */
  kind: 'exceptional' | 'after_close_award' | 'after_close_reversal';
  categoryCode: PointsCategoryCode;
  points: number;
  reason: string;
  activityDate: ISODate;
  reversesId: ID | null;
  proposerCapacity: PointsVoteCapacity;
  state: PointsProposalState;
  createdAt: ISODateTime;
  decidedAt: ISODateTime | null;
  /** One per seat: the vote, or null while it waits. */
  seats: Array<{
    seat: PointsCapacity;
    vote: PointsVote | null;
    standIn: 'chairman' | 'sysadmin' | null;
  }>;
  /** The seat the caller would fill now, or null. */
  mySeat: PointsCapacity | null;
  mine: boolean;
}

export interface PointsProposalInput {
  subjectId: ID;
  /** Required for an exceptional credit (1 to 50); ignored for a catalogue award or a reversal. */
  points?: number | null;
  /** A catalogue code for an after-close award; absent for an exceptional credit. */
  categoryCode?: PointsActivityCode | null;
  activityDate: ISODate;
  reason: string;
  /** An entry of a closed month to reverse. */
  reversesId?: ID | null;
}

export interface PointsInactiveRow {
  subjectId: ID;
  displayName: LocalizedText;
  lastPresent: ISODate | null;
}

export interface PointsTactic {
  id: string;
  text: string;
  done: boolean;
}

export interface PointsWeekPlan {
  chapterId: ID;
  weekStart: ISODate;
  tactics: PointsTactic[];
  /** done ÷ planned, 0 to 1; null when nothing is planned (never 0%). */
  score: number | null;
  /** Text may still change (until the Sunday after the week). */
  editable: boolean;
  /** Only `done` may still change (until the cycle's review week ends). */
  doneEditable: boolean;
  updatedAt: ISODateTime | null;
}

/** `points_cycles`: what every brother sees on the terms tab (percentages only). */
export interface PointsCycles {
  chapterId: ID;
  term: PointsTermHeader | null;
  weeks: Array<{ weekStart: ISODate; cycle: number; week: number; score: number | null }>;
  cycles: Array<{ cycle: number; executionAverage: number | null; total: number }>;
}

export interface PointsLeadLag {
  chapterId: ID;
  cycle: number | null;
  current: PointsLeadLagValues;
  previous: PointsLeadLagValues | null;
}

export interface PointsLeadLagValues {
  executionAverage: number | null;
  officialAttendanceRate: number | null;
  eventsHeld: number;
  eventsPlanned: number;
  contacted: number;
  points: number;
  averagePerBrother: number | null;
  activeBrothers: number;
  newInitiates: number;
}

/** The event editor's field (`event_points_activity`). */
export interface EventPointsActivity {
  eventId: ID;
  /** The stored value, or null for the default from the category. */
  activity: PointsEventActivity | null;
  /** What attendance scores: the stored value or the default; `national_event` for a national event. */
  effective: PointsActivityCode | 'none';
  points: number;
  /** The sheet has a row: the field no longer changes. */
  locked: boolean;
}

export interface PointsCatalogueInput {
  basePoints: number;
  official: boolean;
  active: boolean;
}
