import type { ID, ISODate, ISODateTime, LocalizedText } from './common';
import type { ParentStatus } from './people';

/**
 * Membership applications (M2h.4, M2h.10). The shapes repeat the JSON of the application functions
 * (supabase/migrations/20260101970330 to 970350; zod in supabase/contracts/apply.ts). The belief
 * text and the relatives' names are only in `ApplicationRestricted` (person.restricted.read).
 */
export const APPLICATION_STATUSES = [
  'submitted',
  'in_review',
  'ready_for_ballot',
  'elected',
  'deferred',
  'rejected',
  'initiated',
  'withdrawn',
] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

/** The statuses of an application that is still open (`internal.apply_open_statuses`). */
export const APPLICATION_OPEN_STATUSES: readonly ApplicationStatus[] = [
  'submitted',
  'in_review',
  'ready_for_ballot',
  'elected',
  'deferred',
];

export const APPLICATION_STEPS = ['first_reading', 'second_reading', 'interview'] as const;
export type ApplicationStep = (typeof APPLICATION_STEPS)[number];

export type ApplicationBallotResult = 'elected' | 'deferred' | 'rejected';
export type ApplicationSubmittedBy = 'applicant' | 'parent';

/** Limits of the form, the same as the SQL checks. */
export const APPLY_LIMITS = {
  NAME_MAX: 80,
  INTERESTS_MAX: 500,
  BELIEF_MAX: 500,
  SPONSORS_MAX: 3,
  SPONSOR_NAME_MAX: 200,
  RELATIVES_MAX: 20,
  MAX_AGE_EXCLUSIVE: 40,
  STEP_DAYS_AHEAD: 60,
  OPEN_PER_CHAPTER: 200,
} as const;

export interface ApplicationSummary {
  id: ID;
  reference: string;
  chapterId: ID;
  chapterName: LocalizedText;
  status: ApplicationStatus;
  submittedBy: ApplicationSubmittedBy;
  firstNameEn: string | null;
  lastNameEn: string | null;
  firstNameBg: string | null;
  lastNameBg: string | null;
  age: number | null;
  submittedAt: ISODateTime;
  firstReadingOn: ISODate | null;
  secondReadingOn: ISODate | null;
  interviewOn: ISODate | null;
  ballotResult: ApplicationBallotResult | null;
  initiatedOn: ISODate | null;
  /** Every name and contact was removed (initiated or withdrawn). */
  scrubbed: boolean;
}

export interface ApplicationParent {
  name: string;
  relation: string | null;
  email: string | null;
  phone: string | null;
}

/** What the Chairman sees of the restricted part: never the belief text or the relatives. */
export interface ApplicationRestrictedSummary {
  beliefGiven: boolean;
  sponsorNames: string[];
  sponsorLodge: string | null;
  sponsorLodgeTown: string | null;
  parentStatuses: [ParentStatus | null, ParentStatus | null];
  relativesCount: number;
}

export interface ApplicationDetail extends ApplicationSummary {
  middleNameEn: string | null;
  birthDate: ISODate | null;
  email: string | null;
  phone: string | null;
  addressLine: string | null;
  city: string | null;
  postalCode: string | null;
  schoolName: string | null;
  schoolGrade: string | null;
  interests: string | null;
  howHeard: string | null;
  parents: ApplicationParent[];
  parentConsent: boolean;
  ballotMinutes: { id: ID; number: number; year: number; meetingDate: ISODate } | null;
  decidedAt: ISODateTime | null;
  personId: ID | null;
  updatedAt: ISODateTime;
  /** The caller may act (application.review at the chapter). */
  canAct: boolean;
  /** The caller may open the full confidential part (person.restricted.read). */
  canReadRestricted: boolean;
  restricted: ApplicationRestrictedSummary | null;
}

export interface MasonicRelative {
  name: string;
  relationship?: string;
  lodge?: string;
}

/** The full confidential part (`application_restricted_get`). */
export interface ApplicationRestricted {
  beliefAnswer: string;
  sponsorNames: string[];
  sponsorLodge: string | null;
  sponsorLodgeTown: string | null;
  parent1Status: ParentStatus | null;
  parent2Status: ParentStatus | null;
  masonicRelatives: MasonicRelative[];
}

/** What the public form sends (`service_application_submit` p_input). */
export interface ApplicationSubmitInput {
  chapterId: ID;
  submittedBy: ApplicationSubmittedBy;
  firstNameEn: string;
  middleNameEn?: string;
  lastNameEn: string;
  firstNameBg?: string;
  lastNameBg?: string;
  birthDate: ISODate;
  email?: string;
  phone?: string;
  addressLine?: string;
  city?: string;
  postalCode?: string;
  schoolName?: string;
  schoolGrade?: string;
  interests?: string;
  howHeard?: string;
  parents: Array<{ name: string; relation?: string; email?: string; phone?: string }>;
  parentConsent: boolean;
  privacyAccepted: boolean;
  beliefAnswer: string;
  sponsorNames: string[];
  sponsorLodge?: string;
  sponsorLodgeTown?: string;
  parent1Status?: ParentStatus;
  parent2Status?: ParentStatus;
  masonicRelatives: MasonicRelative[];
}

/** The invisible checks of the public form: the honeypot and the signed start of the form. */
export interface ApplicationFormGuard {
  /** The issued form token (a signed time); the server refuses an answer faster than 20 seconds. */
  token: string;
  /** The honeypot field: always empty for a person. */
  website: string;
  /** Cloudflare Turnstile's token, when the project has a site key. */
  turnstileToken?: string;
}

/** The fields the Chairman may correct (`application_update`). */
export const APPLICATION_EDITABLE_FIELDS = [
  'firstNameEn',
  'middleNameEn',
  'lastNameEn',
  'firstNameBg',
  'lastNameBg',
  'email',
  'phone',
  'addressLine',
  'city',
  'postalCode',
  'schoolName',
  'schoolGrade',
  'interests',
  'howHeard',
  'parent1Name',
  'parent1Relation',
  'parent1Email',
  'parent1Phone',
  'parent2Name',
  'parent2Relation',
  'parent2Email',
  'parent2Phone',
] as const;
export type ApplicationEditableField = (typeof APPLICATION_EDITABLE_FIELDS)[number];
export type ApplicationPatch = Partial<Record<ApplicationEditableField, string>>;

export interface ApplicationFilter {
  chapterId?: ID | null;
  status?: ApplicationStatus | null;
}

/** A chapter the public form lists. */
export interface ApplyChapterOption {
  id: ID;
  slug: string;
  name: LocalizedText;
}
