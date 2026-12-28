import type { ID, ISODate, ISODateTime } from './common';
import type { OfficeCode, OfficeHolder } from './offices';

/**
 * Chapter meeting minutes (Протокол) and their attendance list (Присъствен списък), M2e.3 and
 * M2e.4. The shapes follow `supabase/contracts/governance.ts` (`minutesSchema`).
 */

export const MINUTES_STATUSES = ['draft', 'submitted', 'approved'] as const;
export type MinutesStatus = (typeof MINUTES_STATUSES)[number];

/** The three groups of the Присъствен списък. */
export const MINUTES_GROUPS = ['advisor', 'member', 'visitor'] as const;
export type MinutesGroup = (typeof MINUTES_GROUPS)[number];

export const MINUTES_ATTENDANCE_STATUSES = ['present', 'absent', 'excused'] as const;
export type MinutesAttendanceStatus = (typeof MINUTES_ATTENDANCE_STATUSES)[number];

export const MINUTES_DECISION_KINDS = ['elected', 'appointed', 'resigned', 'vacated'] as const;
export type MinutesDecisionKind = (typeof MINUTES_DECISION_KINDS)[number];

export const BALLOT_READINGS = ['first', 'second', 'vote'] as const;
export type BallotReading = (typeof BALLOT_READINGS)[number];

export const BALLOT_RESULTS = ['elected', 'deferred', 'rejected'] as const;
export type BallotResult = (typeof BALLOT_RESULTS)[number];

/**
 * The agenda answers that have no table of their own (stored as one JSON object; keys of letters
 * and digits, values text up to 2000 characters, booleans, numbers or null).
 */
export interface MinutesAgenda {
  /** 1. The Scribe's attendance report. */
  reportBy?: string | null;
  reportOverrideNote?: string | null;
  messages?: string | null;
  /** 2. Adoption of the previous minutes. */
  previousAdopted?: boolean | null;
  /** 3. Treasurer's report: a note when the balance differs. */
  balanceNote?: string | null;
  /** 4. Admissions committee report. */
  admissionsBy?: string | null;
  admissionsNotes?: string | null;
  /** 6. Initiation. */
  initiated?: string | null;
  degreeOpenedAt?: string | null;
  raised?: string | null;
  /** 7. Officer elections: the result text. */
  electionResult?: string | null;
  /** 8. Other business. */
  otherMatters?: string | null;
  otherDecisions?: string | null;
  announcements?: string | null;
}

export const MINUTES_AGENDA_KEYS = [
  'reportBy',
  'reportOverrideNote',
  'messages',
  'previousAdopted',
  'balanceNote',
  'admissionsBy',
  'admissionsNotes',
  'initiated',
  'degreeOpenedAt',
  'raised',
  'electionResult',
  'otherMatters',
  'otherDecisions',
  'announcements',
] as const satisfies ReadonlyArray<keyof MinutesAgenda>;

/** Amounts in euro cents (agenda items 2 and 3). */
export interface MinutesMoney {
  currency: 'EUR';
  openingBalanceCents: number | null;
  receivedCents: number | null;
  spentCents: number | null;
  balanceCents: number | null;
  balanceOn: ISODate | null;
  /** The Scribe ticked "differs": the balance check is skipped. */
  balanceDiffers: boolean;
}

export interface MinutesPersonInput {
  personId: ID | null;
  userId: ID | null;
}

export interface MinutesStationInput extends MinutesPersonInput {
  officeCode: OfficeCode;
}

/** One row of the attendance picker: a person (registry or account) or a visitor. */
export interface MinutesAttendanceRow extends MinutesPersonInput {
  /** Set once saved; used by "Approve excuse". */
  id?: ID;
  group: MinutesGroup;
  status: MinutesAttendanceStatus;
  visitor: { name: string; chapter: string | null } | null;
  /** The advisor group: the person's chapter or jurisdiction (free text). */
  jurisdiction: string | null;
  /** Display only: the person's names (filled by the server). */
  displayName?: OfficeHolder['displayName'];
  /** Display only: whether the Chairman approved the excuse (317.9). */
  excuseApproved?: boolean;
}

export interface MinutesDecisionInput extends MinutesPersonInput {
  officeCode: OfficeCode;
  kind: MinutesDecisionKind;
}

export interface MinutesBallotInput {
  candidateName: string;
  reading: BallotReading;
  result: BallotResult | null;
}

/** What the editor saves (`save_minutes` p_data). */
export interface MinutesInput {
  number?: number | null;
  year?: number | null;
  meetingDate: ISODate;
  place: string;
  eventId: ID | null;
  openedInitiatoryAt: string | null;
  openedDemolayAt: string | null;
  closedAt: string | null;
  visitorsWelcomedBy: string | null;
  agenda: MinutesAgenda;
  money: MinutesMoney;
  stations: MinutesStationInput[];
  attendance: MinutesAttendanceRow[];
  decisions: MinutesDecisionInput[];
  ballot: MinutesBallotInput[];
}

export interface BallotCounts {
  elected: number;
  deferred: number;
  rejected: number;
}

export interface MinutesSummary {
  id: ID;
  chapterId: ID;
  number: number;
  year: number;
  meetingDate: ISODate;
  status: MinutesStatus;
  submittedAt: ISODateTime | null;
  approvedAt: ISODateTime | null;
  ballotCounts: BallotCounts;
}

export interface MinutesAttendanceView {
  id: ID;
  group: MinutesGroup;
  person: OfficeHolder | null;
  visitor: { name: string; chapter: string | null } | null;
  jurisdiction: string | null;
  status: MinutesAttendanceStatus;
  excuseApproved: boolean;
}

export interface MinutesBallotView {
  id: ID;
  candidateName: string;
  reading: BallotReading;
  result: BallotResult | null;
}

/** The full minutes as the server returns them. */
export interface Minutes {
  id: ID;
  chapterId: ID;
  number: number;
  year: number;
  meetingDate: ISODate;
  place: string | null;
  eventId: ID | null;
  openedInitiatoryAt: string | null;
  openedDemolayAt: string | null;
  closedAt: string | null;
  visitorsWelcomedBy: string | null;
  agenda: MinutesAgenda;
  money: MinutesMoney;
  ballotCounts: BallotCounts;
  /** Null without `minutes.ballot.read`: only the counts. */
  ballot: MinutesBallotView[] | null;
  status: MinutesStatus;
  draftedBy: OfficeHolder | null;
  submittedAt: ISODateTime | null;
  approvedBy: OfficeHolder | null;
  approvedAt: ISODateTime | null;
  returnNote: string | null;
  resourceId: ID | null;
  stations: Array<{ officeCode: OfficeCode; person: OfficeHolder | null }>;
  attendance: MinutesAttendanceView[];
  decisions: Array<{
    id: ID;
    officeCode: OfficeCode;
    person: OfficeHolder | null;
    kind: MinutesDecisionKind;
  }>;
}

export interface MinutesQuery {
  chapterId?: ID | null;
  status?: MinutesStatus | null;
}

/** A row where the event sheet already says something else (not overwritten by the mirror). */
export interface MinutesDifference {
  userId: ID;
  sheet: MinutesAttendanceStatus;
  minutes: MinutesAttendanceStatus;
}

export interface ApproveMinutesResult {
  minutes: Minutes;
  mirrored: number;
  differences: MinutesDifference[];
}

/** 317.9: an officer absent without an approved excuse at three or more approved meetings in a row. */
export interface AbsenceFlag {
  termId: ID;
  officeCode: OfficeCode;
  count: number;
  minutesIds: ID[];
}
