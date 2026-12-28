import type { ID, ISODate, ISODateTime, LocalizedText } from './common';
import type { OfficeCode, OfficeHolder } from './offices';

/**
 * "About your chapter" (M2e.5): the first sign-in gap questions for the Chairman, the Master
 * Councilor and the chapter's advisors, and their review. Officer questions only (owner answer 3
 * of 2026-12-24); shapes follow `supabase/contracts/governance.ts`.
 */

export const SETUP_ANSWER_KINDS = ['office_holder', 'person_active'] as const;
export type SetupAnswerKind = (typeof SETUP_ANSWER_KINDS)[number];

export const SETUP_ANSWERS = ['person', 'vacant', 'unknown', 'active', 'inactive'] as const;
export type SetupAnswerValue = (typeof SETUP_ANSWERS)[number];

export const SETUP_ANSWER_STATUSES = ['applied', 'pending', 'rejected'] as const;
export type SetupAnswerStatus = (typeof SETUP_ANSWER_STATUSES)[number];

/** "Ask me later" at most three times; then the card stays and nothing blocks sign-in. */
export const SETUP_MAX_DEFERRALS = 3;
/** At most 30 "is this person still active?" questions at a time. */
export const SETUP_ACTIVITY_CAP = 30;

/** One person of the chapter as the step lists them: names and member type, no contact data. */
export interface SetupPerson {
  personId: ID | null;
  userId: ID | null;
  displayName: LocalizedText;
  memberType: string;
  hasAccount: boolean;
}

export interface SetupProgress {
  deferrals: number;
  completedAt: ISODateTime | null;
}

export interface SetupAnswer {
  id: ID;
  chapterId: ID;
  kind: SetupAnswerKind;
  officeCode: OfficeCode | null;
  person: OfficeHolder | null;
  answer: SetupAnswerValue;
  startsOn: ISODate | null;
  status: SetupAnswerStatus;
  termId: ID | null;
  createdAt: ISODateTime;
  answeredBy: OfficeHolder | null;
}

/** What the step needs (`chapter_setup_gaps`). */
export interface ChapterSetupGaps {
  chapterId: ID;
  /** Offices with no open term: the 23 chapter offices and the Chairman. */
  vacantOffices: OfficeCode[];
  people: SetupPerson[];
  /** Pending answers, for a reviewer only. */
  pending: SetupAnswer[];
  canReview: boolean;
  progress: SetupProgress;
}

export interface SetupAnswerInput {
  kind: SetupAnswerKind;
  officeCode?: OfficeCode | null;
  personId?: ID | null;
  userId?: ID | null;
  answer: SetupAnswerValue;
  startsOn?: ISODate | null;
}

/** A question the step asks (`findGaps`). */
export type SetupQuestion =
  | { kind: 'office_holder'; officeCode: OfficeCode }
  | { kind: 'person_active'; person: SetupPerson };
