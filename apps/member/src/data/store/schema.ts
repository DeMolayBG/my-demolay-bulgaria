import type {
  Announcement,
  ConversationKind,
  HideReason,
  LocalizedText,
  PollKind,
  PollResults,
  PushSwitchCategory,
  ObligatoryDayId,
  MuteReason,
  ReportOutcome,
  ReportReason,
  ReportStatus,
  AttendanceRecord,
  AuditLogEntry,
  Chapter,
  DemoRoleOverride,
  Event,
  ID,
  InAppMessage,
  Invitation,
  ISODate,
  ISODateTime,
  MemberPrivateFields,
  MemberProfile,
  Notification,
  OnboardingRecord,
  QuestionnaireInput,
  TourKey,
  PositionRoleMapping,
  Resource,
  RoleAssignment,
  RSVP,
  SignupInput,
  SignupRequest,
  SpecialAssignment,
  RegistryMemberType,
  RegistryPlanAction,
  RegistryStatus,
  SyncCounts,
  SyncException,
  SyncJobStatus,
  SyncResult,
  TicketMessage,
  TicketSummary,
  User,
} from '@/domain';
import type {
  ApplicationBallotResult,
  ApplicationRestricted,
  ApplicationStatus,
  ApplicationSubmittedBy,
} from '@/domain/types/applications';
import type {
  ClaimStep,
  EnrichmentAnswers,
  PersonMemberType,
  PersonPosition,
  PersonRestricted,
  PersonSource,
  RolloutWave,
  WaveNumber,
} from '@/domain/types/people';
import type {
  AdjustmentKind,
  Cadence,
  Cents,
  DuesRates,
  DuesSettings,
  Ledger,
  LegacyCurrency,
  LegacyKind,
  PaymentMethod,
  ReceiptState,
} from '@/domain/types/dues';
import type { OfficeTerm } from '@/domain/types/offices';
import type {
  PointsCapacity,
  PointsCategory,
  PointsCategoryCode,
  PointsSource,
  PointsTactic,
  PointsVoteCapacity,
} from '@/domain/types/points';
import type {
  MinutesAgenda,
  MinutesAttendanceStatus,
  MinutesBallotInput,
  MinutesDecisionInput,
  MinutesGroup,
  MinutesMoney,
  MinutesStationInput,
  MinutesStatus,
} from '@/domain/types/minutes';
import type {
  SetupAnswerKind,
  SetupAnswerStatus,
  SetupAnswerValue,
} from '@/domain/types/chapterSetup';

/**
 * Bump whenever the seed data or record shapes change: stale sessionStorage snapshots with a
 * different version are discarded and re-seeded on next load.
 */
export const SCHEMA_VERSION = 32;

/**
 * One sign-in (the mock's `usage_sessions`, M2g.1): the full IP address (fictional, documentation
 * ranges only in the seed), the approximate city and snapshots taken at sign-in.
 */
export interface UsageSessionRow {
  id: ID;
  userId: ID;
  chapterId: ID | null;
  memberType: 'active' | 'senior' | 'advisor' | 'parent' | null;
  isMinor: boolean;
  startedAt: ISODateTime;
  lastSeenAt: ISODateTime;
  ip: string | null;
  countryCode: string | null;
  region: string | null;
  city: string | null;
  lat: number | null;
  lon: number | null;
  uaFamily: string | null;
  deviceClass: 'phone' | 'tablet' | 'desktop' | 'other' | null;
}

/** One decision on a library submission (the mock's `resource_reviews`, M2g.3). */
export interface ResourceReviewRow {
  id: ID;
  resourceId: ID;
  /** `submitted` marks a resource as a member submission; the others are the decisions. */
  decision: 'submitted' | 'approved' | 'rejected' | 'withdrawn';
  reason: string | null;
  reviewerId: ID;
  decidedAt: ISODateTime;
}

/** A parents' post (the mock's `parent_posts`, M2g.8): plain text, the author's id, the decision. */
export interface ParentPostRow {
  id: ID;
  authorId: ID;
  kind: 'idea' | 'request' | 'proposal';
  title: string;
  body: string;
  status: 'pending' | 'published' | 'rejected' | 'withdrawn';
  createdAt: ISODateTime;
  publishedAt: ISODateTime | null;
  decidedBy: ID | null;
  decidedAt: ISODateTime | null;
  rejectReason: string | null;
}

/** One feature event (the mock's `usage_events`): a route id code, never a URL or free text. */
export interface UsageEventRow {
  id: ID;
  sessionId: ID;
  userId: ID;
  chapterId: ID | null;
  isMinor: boolean;
  occurredAt: ISODateTime;
  kind: 'page' | 'feature';
  featureKey: string;
}

/** The role tours one person has seen (M2g.10); `id` = userId. */
export interface TourSeenRecord {
  id: ID;
  userId: ID;
  keys: TourKey[];
  updatedAt: ISODateTime;
}

/** Chat (M2h): the rows of the emulated chat tables; group membership is derived, never stored. */
export interface ConversationRow {
  id: ID;
  kind: ConversationKind;
  chapterId: ID | null;
  /** The two user ids sorted and joined with ':' (direct only). */
  directKey: string | null;
  createdBy: ID | null;
  createdAt: ISODateTime;
  lastMessageAt: ISODateTime | null;
}
/** `id` = `${conversationId}:${userId}`. */
export interface ConversationParticipantRow {
  id: ID;
  conversationId: ID;
  userId: ID;
  lastReadMessageId: number | null;
}
/** `id` = String(seq). */
export interface ChatMessageRow {
  id: ID;
  seq: number;
  conversationId: ID;
  senderId: ID | null;
  body: string;
  createdAt: ISODateTime;
  hiddenAt: ISODateTime | null;
  hiddenBy: ID | null;
  hiddenReason: HideReason | null;
}
/** `id` = `${blockerId}:${blockedId}`. */
export interface UserBlockRow {
  id: ID;
  blockerId: ID;
  blockedId: ID;
  createdAt: ISODateTime;
}
/** `id` = `${conversationId}:${userId}`. */
export interface GroupMuteRow {
  id: ID;
  conversationId: ID;
  userId: ID;
  mutedBy: ID | null;
  reason: MuteReason;
  mutedUntil: ISODateTime;
  liftedAt: ISODateTime | null;
}
export interface MessageReportRow {
  id: ID;
  conversationId: ID;
  messageId: number | null;
  reporterId: ID | null;
  reason: ReportReason;
  note: string | null;
  status: ReportStatus;
  createdAt: ISODateTime;
  closedBy: ID | null;
  closedAt: ISODateTime | null;
  outcome: ReportOutcome | null;
  outcomeNote: string | null;
}
/** The help center (M2h.9). */
export interface FaqItemRow {
  id: ID;
  position: number;
  questionBg: string;
  questionEn: string;
  answerBg: string;
  answerEn: string;
  published: boolean;
  updatedAt: ISODateTime;
  updatedBy: ID | null;
}
/**
 * A comment on a news post (M2h.8) or a parents' post (follow-up, 20260101985010): exactly one of
 * `postId` and `parentPostId` is set. A deleted one keeps the row with an empty body.
 */
export interface CommentRow {
  id: ID;
  postId: ID | null;
  parentPostId: ID | null;
  authorId: ID | null;
  body: string;
  createdAt: ISODateTime;
  deletedAt: ISODateTime | null;
  hiddenAt: ISODateTime | null;
  hiddenBy: ID | null;
  hiddenReason: HideReason | null;
}
/** A read confirmation (M2j); `id` = `${postId}:${userId}`. */
export interface PostAckRow {
  id: string;
  postId: ID;
  userId: ID;
  ackedAt: ISODateTime;
}
/** A poll on a post or an event (M2j). */
export interface PollRow {
  id: ID;
  postId: ID | null;
  eventId: ID | null;
  question: LocalizedText;
  kind: PollKind;
  maxChoices: number | null;
  results: PollResults;
  closesAt: ISODateTime;
  closedEarlyAt: ISODateTime | null;
  createdBy: ID;
  createdAt: ISODateTime;
  options: Array<{ id: ID; label: LocalizedText }>;
}
/** One chosen option (M2j); `id` = `${pollId}:${optionId}:${userId}`. Never shown for an anonymous poll. */
export interface PollVoteRow {
  id: string;
  pollId: ID;
  optionId: ID;
  userId: ID;
  votedAt: ISODateTime;
}
/** A device registered for phone notifications (M2j); `id` = the endpoint. */
export interface PushDeviceRow {
  id: string;
  userId: ID;
  createdAt: ISODateTime;
}
/** Guidance for one obligatory day (`public.obligatory_day_guides`); `id` = the day. */
export interface ObligatoryDayGuideRow {
  id: ObligatoryDayId;
  window: { bg: string; en: string };
  ideas: { bg: string[]; en: string[] };
  updatedAt: ISODateTime;
  updatedBy: ID | null;
}
/** An idea proposed for an obligatory day (`public.obligatory_day_idea_proposals`, 20260101985110). */
export interface ObligatoryDayIdeaRow {
  id: ID;
  day: ObligatoryDayId;
  body: string;
  proposedBy: ID | null;
  status: 'pending' | 'approved' | 'rejected';
  reason: string | null;
  decidedBy: ID | null;
  decidedAt: ISODateTime | null;
  createdAt: ISODateTime;
}
/** A parent's phone-notification switches for a minor (`public.minor_push_controls`); `id` = child id. */
export interface MinorPushControlRow {
  id: ID;
  allOff: boolean;
  offCategories: PushSwitchCategory[];
  updatedBy: ID | null;
  updatedAt: ISODateTime;
}
/** `id` = the setting key (app.settings). */
export interface SettingRow {
  id: string;
  value: string;
}
/** `id` = userId. */
export interface ChatUserRow {
  id: ID;
  noticeAckAt: ISODateTime | null;
}

/** Server-side member record (public profile + restricted fields). Never returned to the UI as-is. */
export interface MemberRecord extends MemberProfile {
  /** = userId (every stored entity is keyed by `id`). */
  id: ID;
  private: Omit<MemberPrivateFields, 'phoneVerifiedAt'>;
  /** When the phone was last confirmed with a code; absent means verified at `joinedAt`, null means never verified. */
  phoneVerifiedAt?: ISODateTime | null;
  /** A requested but unconfirmed phone change. The stored number does not change until confirmed. */
  pendingPhone?: PendingPhoneRecord;
  /** Message language of emails and text messages; absent reads as `bg` (decision 42). */
  language?: 'bg' | 'en';
}

export interface PendingPhoneRecord {
  phone: string;
  code: string;
  expiresAt: ISODateTime;
  attemptsLeft: number;
}

/** Demo credential record. Plain text ONLY because this is a prototype; production uses Argon2id hashes. */
export interface CredentialRecord {
  /** = user id */
  id: ID;
  username: string;
  password: string;
  passwordUpdatedAt: ISODateTime;
}

export interface ReadReceipt {
  /** `${postId}:${userId}` */
  id: string;
  postId: ID;
  userId: ID;
  readAt: ISODateTime;
}

/** The stored result of an import (position and role changes; filled when applied or failed). */
export interface SyncResultRecord extends SyncResult {
  /** = jobId */
  id: ID;
}

/** An import as stored (the file itself is never kept: only its hash and the staged plan rows). */
export interface RegistryImportRecord {
  id: ID;
  filename: string;
  sha256: string;
  status: SyncJobStatus;
  rowCount: number;
  uploadedBy: ID | null;
  uploadedAt: ISODateTime;
  appliedAt: ISODateTime | null;
  counts: SyncCounts;
  /** Hash of the plan at the last validation. */
  planHash: string | null;
  /** Staged rows are purged after this time (30 days after applying; not modelled). */
  purgeAt: ISODateTime | null;
}

/**
 * A staged row. NO names and NO birth dates: they are reduced to `identityKey` when the rows are
 * staged. The DeM ID appears only here and in `registryPeople`.
 */
export interface RegistryImportRowRecord {
  /** `${importId}:${rowNo}` */
  id: ID;
  importId: ID;
  rowNo: number;
  externalRef: string;
  demId: string;
  chapterCode: string;
  positionCode: string | null;
  positionTitleEn: string | null;
  positionTitleBg: string | null;
  memberType: RegistryMemberType;
  registryStatus: RegistryStatus;
  isAdult: boolean;
  parentalConsentDate: string | null;
  identityKey: string;
  planAction: RegistryPlanAction | null;
  matchedUserId: ID | null;
}

/** The registry's view of a person (what the last applied import said). */
export interface RegistryPersonRecord {
  /** = demId */
  id: ID;
  demId: string;
  externalRef: string;
  chapterCode: string;
  positionCode: string | null;
  positionTitleEn: string | null;
  positionTitleBg: string | null;
  memberType: RegistryMemberType;
  registryStatus: RegistryStatus;
  identityKey: string;
  updatedAt: ISODateTime;
}

/** Registry chapter code → chapter (a code that is not here makes a row "unknown chapter"). */
export interface RegistryChapterCodeRecord {
  /** = code */
  id: string;
  code: string;
  chapterId: ID;
  createdAt: ISODateTime;
}

/**
 * A pre-loaded person (the registry of M2d). Organisation-owned fields; for a claimed person the
 * account owns the contact fields and the repositories read them from the member row instead.
 */
export interface PersonRecordRow {
  id: ID;
  /** Issued only by DeMolay International; null until then. */
  demId: string | null;
  /** The import's upsert key: the DeM ID, or `ledger-row-<n>`. Never changes. */
  importKey: string;
  firstNameEn: string;
  middleNameEn: string | null;
  lastNameEn: string;
  firstNameBg: string | null;
  middleNameBg: string | null;
  lastNameBg: string | null;
  /** The class as imported. */
  memberType: PersonMemberType;
  diStatus: string | null;
  advisorStatus: string | null;
  chapterId: ID;
  chapterCode: string | null;
  majorityOn: string | null;
  birthDate: string | null;
  birthDateSelfDeclared: boolean;
  email: string | null;
  phone: string | null;
  addressLine: string | null;
  city: string | null;
  postalCode: string | null;
  country: string | null;
  positions: PersonPosition[];
  rolloutWave: WaveNumber | null;
  waveAssignedBy: ID | null;
  /** No reference to `members`: a rejected claim erases the account and the record survives. */
  claimedUserId: ID | null;
  claimedAt: ISODateTime | null;
  claimSentAt: ISODateTime | null;
  claimSendCount: number;
  source: PersonSource;
  ledgerMatched: boolean;
  /** A claimant's correction note (never applied). */
  corrections: string | null;
  claimStep: ClaimStep;
  /** No chapter on file: the person waits in the hidden holding chapter and picks one at first sign-in. */
  needsChapter?: boolean;
  /** The birth date differs between eScribe and the ledger: confirmed at first sign-in. */
  needsBirthDateConfirm?: boolean;
  isFictional: boolean;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

// ---------------------------------------------------------------------------------------------
// Dues (M2f). One record holds the whole ledger: the engine in `data/mock/services/dues.ts` is a set of pure functions over
// it, the way the SQL band is a set of functions over its tables.
// ---------------------------------------------------------------------------------------------

/** A registry person of the dues ledger (the mock's `person_records`). A subject is a person or a self-signup member. */
export interface DuesPersonRow {
  id: ID;
  demId: string | null;
  chapterId: ID;
  nameEn: string;
  nameBg: string;
  memberType: 'active' | 'senior' | 'advisor' | 'parent';
  status: 'pending' | 'active' | 'suspended' | 'expelled';
  birthDate: ISODate | null;
  /** The account that claimed the person, if any. */
  claimedUserId: ID | null;
}
export interface DuesPlanRow {
  id: ID;
  subjectId: ID;
  cadence: Cadence;
  effectiveFrom: ISODate;
  chosenBy: ID | null;
}
export interface DuesChargeRow {
  id: ID;
  subjectId: ID;
  cadence: Cadence;
  periodStart: ISODate;
  periodEnd: ISODate;
  dueDate: ISODate;
  monthsCharged: number;
  amountCents: Cents;
  state: 'open' | 'void';
  voidReason: string | null;
}
export interface DuesPaymentRow {
  id: ID;
  subjectId: ID;
  ledger: Ledger;
  method: PaymentMethod;
  amountCents: Cents;
  receivedOn: ISODate;
  reference: string | null;
  note: string | null;
  state: 'valid' | 'void';
  voidReason: string | null;
  recordedBy: ID | null;
  createdAt: ISODateTime;
}
export interface DuesAdjustmentRow {
  id: ID;
  subjectId: ID;
  ledger: Ledger;
  kind: AdjustmentKind;
  deltaCents: Cents;
  reasonCode: string;
  note: string | null;
  createdBy: ID;
  createdAt: ISODateTime;
}
export interface DuesLegacyRow {
  id: ID;
  subjectId: ID;
  year: number | null;
  kind: LegacyKind;
  amountCents: Cents;
  originalMinor: number;
  originalCurrency: LegacyCurrency;
  note: string | null;
}
export interface DuesReceiptRow {
  id: ID;
  paymentId: ID;
  number: string;
  issuedAt: ISODateTime;
  purpose: 'dues' | 'old_debts';
  periodFrom: ISODate | null;
  periodTo: ISODate | null;
  state: ReceiptState;
  cancelledAt: ISODateTime | null;
}
export interface DuesSessionRow {
  id: ID;
  subjectId: ID;
  ledger: Ledger;
  amountCents: Cents;
  reference: string;
  aheadMonths: number;
  state: 'pending' | 'paid' | 'expired' | 'rejected';
  createdBy: ID;
}
export interface DuesState {
  settings: DuesSettings;
  rates: DuesRates[];
  people: DuesPersonRow[];
  plans: DuesPlanRow[];
  charges: DuesChargeRow[];
  payments: DuesPaymentRow[];
  adjustments: DuesAdjustmentRow[];
  legacy: DuesLegacyRow[];
  receipts: DuesReceiptRow[];
  /** Last receipt number per year. */
  receiptCounters: Record<string, number>;
  /** `<chargeId>:<stage>` of the reminders sent. */
  reminders: string[];
  sessions: DuesSessionRow[];
  /** The dates the daily run has run for. */
  runs: ISODate[];
}
/** The one record of the `duesLedger` collection (`id` = 'ledger'). */
export interface DuesLedgerRow {
  id: ID;
  state: DuesState;
}

// ---------------------------------------------------------------------------------------------
// Donations (owner, 2026-12-29; `public.donation_sessions`, `donation_subscriptions`, `donation_payments`).
// ---------------------------------------------------------------------------------------------

export interface DonationSessionRow {
  id: ID;
  userId: ID;
  kind: 'one_off' | 'monthly';
  amountCents: number;
  state: 'pending' | 'paid' | 'expired' | 'rejected';
  createdAt: ISODateTime;
}

export interface DonationSubscriptionRow {
  id: ID;
  userId: ID;
  sessionId: ID;
  amountCents: number;
  state: 'active' | 'cancelled';
  startedAt: ISODateTime;
  cancelledAt: ISODateTime | null;
  cancelledBy: 'donor' | 'provider' | null;
}

export interface DonationPaymentRow {
  id: ID;
  userId: ID;
  kind: 'one_off' | 'monthly';
  /** Follow-up 2026-12-29: a card gift, or a bank transfer recorded by a national recorder. */
  method: 'card' | 'bank_transfer';
  amountCents: number;
  receivedOn: ISODate;
  sessionId: ID | null;
  subscriptionId: ID | null;
  /** The bank reference of a recorded transfer. */
  reference: string | null;
  recordedBy: ID | null;
  createdAt: ISODateTime;
}

/** `public.donation_preferences` (id = the account): named to the treasurer, receipts. */
export interface DonationPreferenceRow {
  id: ID;
  showName: boolean;
  wantsReceipt: boolean;
  updatedAt: ISODateTime;
}

/** `public.donation_receipts` (id = the payment). */
export interface DonationReceiptRow {
  id: ID;
  number: string;
  issuedAt: ISODateTime;
}

/** `public.donation_campaign_consents`: append-only; the newest row of an account counts. */
export interface DonationCampaignConsentRow {
  id: ID;
  userId: ID;
  version: string;
  granted: boolean;
  givenAt: ISODateTime;
}

// ---------------------------------------------------------------------------------------------
// Brothers' points (M2k). One record holds the ledger, the proposals, the closes, the plans and the contacts: the engine
// in `data/mock/services/points.ts` is a set of functions over it, the way the SQL band 99 is a set over its tables.
// ---------------------------------------------------------------------------------------------

export interface PointsEntryRow {
  id: ID;
  /** The brother: his registry record, else his account. */
  subjectId: ID;
  chapterId: ID;
  termId: ID;
  categoryCode: PointsCategoryCode;
  activityDate: ISODate;
  bookedMonth: ISODate;
  cycle: number;
  basePoints: number;
  multiplier: 1 | 2;
  points: number;
  kind: 'award' | 'reversal';
  reversesId: ID | null;
  source: PointsSource;
  sourceRef: ID | null;
  reason: string | null;
  giverCapacity: PointsVoteCapacity | null;
  /** Null for the automatic rows. */
  createdBy: ID | null;
  createdAt: ISODateTime;
}

export interface PointsProposalRow {
  id: ID;
  chapterId: ID;
  termId: ID;
  subjectId: ID;
  kind: 'exceptional' | 'after_close_award' | 'after_close_reversal';
  categoryCode: PointsCategoryCode;
  points: number;
  reason: string;
  activityDate: ISODate;
  reversesId: ID | null;
  proposedBy: ID;
  proposerCapacity: PointsVoteCapacity;
  state: 'open' | 'approved' | 'rejected' | 'withdrawn' | 'expired';
  entryId: ID | null;
  createdAt: ISODateTime;
  decidedAt: ISODateTime | null;
}

export interface PointsVoteRow {
  proposalId: ID;
  seat: PointsCapacity;
  capacity: PointsVoteCapacity;
  userId: ID;
  vote: 'approve' | 'reject';
  reason: string | null;
  votedAt: ISODateTime;
}

export interface PointsLedgerState {
  catalogue: PointsCategory[];
  catalogueVersions: Array<{
    version: number;
    effectiveFrom: ISODate;
    changedBy: ID | null;
    reason: string;
  }>;
  entries: PointsEntryRow[];
  /** Automatic sources waiting for an MC term that covers their date. */
  pending: Array<{ source: 'minutes' | 'attendance'; ref: ID }>;
  proposals: PointsProposalRow[];
  votes: PointsVoteRow[];
  closes: Array<{ chapterId: ID; month: ISODate; closedAt: ISODateTime; closedBy: ID | null }>;
  plans: Array<{
    chapterId: ID;
    termId: ID;
    weekStart: ISODate;
    tactics: PointsTactic[];
    updatedBy: ID;
    updatedAt: ISODateTime;
  }>;
  contacts: Array<{ chapterId: ID; subjectId: ID; contactedOn: ISODate; contactedBy: ID }>;
  /** An event's own "points for attendance" (`events.points_activity`); absent: the default from the category. */
  eventActivity: Record<ID, string>;
  /** `<user>:<source>` of the "you received points" notifications sent (the SQL dedupe key). */
  notified: string[];
  /** When the feature was last turned on; automatic awards start from here (no backfill). */
  enabledAt?: ISODateTime | null;
}

/** The one record of the `pointsLedger` collection (`id` = 'ledger'). */
export interface PointsLedgerRow {
  id: ID;
  state: PointsLedgerState;
}

/** The restricted record, 1:1 with a person (`id` = the person id). Read only through audited calls. */
export interface PersonRestrictedRow extends PersonRestricted {
  id: ID;
}

/** The three rollout waves (reference rows); `people` is derived, so it is not stored. */
export interface RolloutWaveRow extends Omit<RolloutWave, 'people'> {
  /** = String(wave) */
  id: ID;
}

/** A member's enrichment answers (`id` = user id). */
export interface EnrichmentRecord extends EnrichmentAnswers {
  id: ID;
  userId: ID;
  updatedAt: ISODateTime;
}

/** An email the mock "queued" (nothing is sent). Holds the key and the first name only. */
export interface MailOutboxRecord {
  id: ID;
  /** The member the mail is for, when the recipient has an account. */
  userId: ID | null;
  /** Domain only for a recipient without an account (a parent invited before sign-up). */
  recipientDomain: string | null;
  /** Template key, e.g. `seniorCongrats` or `parentInvite`. */
  key: string;
  mode: 'immediate';
  /** The recipient's language, or `both` when none is known. */
  language: 'bg' | 'en' | 'both';
  params: Record<string, string>;
  createdAt: ISODateTime;
}

/** A helpdesk ticket as stored: the requester is an id, the summary fields are derived. */
export type TicketRecord = Omit<TicketSummary, 'requester' | 'messageCount' | 'lastSide'> & {
  requesterId: ID;
};

/** Every collection: records keyed by id. */
export interface DatabaseCollections {
  users: Record<ID, User>;
  credentials: Record<ID, CredentialRecord>;
  members: Record<ID, MemberRecord>;
  chapters: Record<ID, Chapter>;
  roleAssignments: Record<ID, RoleAssignment>;
  specialAssignments: Record<ID, SpecialAssignment>;
  positionMappings: Record<ID, PositionRoleMapping>;
  announcements: Record<ID, Announcement>;
  announcementReads: Record<string, ReadReceipt>;
  events: Record<ID, Event>;
  rsvps: Record<ID, RSVP>;
  attendance: Record<ID, AttendanceRecord>;
  resources: Record<ID, Resource>;
  notifications: Record<ID, Notification>;
  messages: Record<ID, InAppMessage>;
  auditLog: Record<ID, AuditLogEntry>;
  registryImports: Record<ID, RegistryImportRecord>;
  registryImportRows: Record<ID, RegistryImportRowRecord>;
  registryPeople: Record<ID, RegistryPersonRecord>;
  registryChapterCodes: Record<string, RegistryChapterCodeRecord>;
  registryExceptions: Record<ID, SyncException>;
  registryImportChanges: Record<ID, SyncResultRecord>;
  signupRequests: Record<ID, SignupRequest>;
  invitations: Record<ID, Invitation>;
  onboarding: Record<ID, OnboardingRecord>;
  questionnaireResponses: Record<ID, QuestionnaireResponseRecord>;
  questionnaireReviews: Record<ID, QuestionnaireReviewRecord>;
  /** Role tours seen, one record per person (M2g.10). */
  toursSeen: Record<ID, TourSeenRecord>;
  /** Usage analytics raw rows (M2g.1/M2g.4); the mock computes the roll-up on read. */
  usageSessions: Record<ID, UsageSessionRow>;
  resourceReviews: Record<ID, ResourceReviewRow>;
  parentPosts: Record<ID, ParentPostRow>;
  usageEvents: Record<ID, UsageEventRow>;
  tickets: Record<ID, TicketRecord>;
  ticketMessages: Record<ID, TicketMessage>;
  personRecords: Record<ID, PersonRecordRow>;
  personRestricted: Record<ID, PersonRestrictedRow>;
  rolloutWaves: Record<ID, RolloutWaveRow>;
  memberEnrichment: Record<ID, EnrichmentRecord>;
  mailOutbox: Record<ID, MailOutboxRecord>;
  duesLedger: Record<ID, DuesLedgerRow>;
  /** Donations (owner, 2026-12-29): prepared card sessions, monthly donations, money received. */
  donationSessions: Record<ID, DonationSessionRow>;
  donationSubscriptions: Record<ID, DonationSubscriptionRow>;
  donationPayments: Record<ID, DonationPaymentRow>;
  /** Donations follow-up (2026-12-29): the donors' choices, the receipts, the fundraising-contact consents. */
  donationPreferences: Record<ID, DonationPreferenceRow>;
  donationReceipts: Record<ID, DonationReceiptRow>;
  donationCampaignConsents: Record<ID, DonationCampaignConsentRow>;
  /** Brothers' points (M2k): one record, `id` = 'ledger'. */
  pointsLedger: Record<ID, PointsLedgerRow>;
  /** Chapter office terms (M2e, `public.office_terms`). */
  officeTerms: Record<ID, OfficeTermRecord>;
  /** Chapter meeting minutes with their child rows (M2e, `public.chapter_minutes` and children). */
  minutes: Record<ID, MinutesRecord>;
  /** "About your chapter" answers (M2e, `public.chapter_setup_answers`). */
  setupAnswers: Record<ID, SetupAnswerRecord>;
  /** The step's own progress per person and chapter (`public.chapter_setup_progress`). */
  setupProgress: Record<ID, SetupProgressRecord>;
  conversations: Record<ID, ConversationRow>;
  conversationParticipants: Record<ID, ConversationParticipantRow>;
  chatMessages: Record<ID, ChatMessageRow>;
  userBlocks: Record<ID, UserBlockRow>;
  groupMutes: Record<ID, GroupMuteRow>;
  messageReports: Record<ID, MessageReportRow>;
  chatUsers: Record<ID, ChatUserRow>;
  faqItems: Record<ID, FaqItemRow>;
  appSettings: Record<string, SettingRow>;
  comments: Record<ID, CommentRow>;
  postAcks: Record<string, PostAckRow>;
  polls: Record<ID, PollRow>;
  pollVotes: Record<string, PollVoteRow>;
  pushDevices: Record<string, PushDeviceRow>;
  minorPushControls: Record<ID, MinorPushControlRow>;
  obligatoryDayGuides: Record<string, ObligatoryDayGuideRow>;
  obligatoryDayIdeas: Record<ID, ObligatoryDayIdeaRow>;
  /** Membership applications with their restricted part (M2h, `public.membership_applications`). */
  applications: Record<ID, ApplicationRecord>;
  /** Enquiries from the public website (M5, `public.enquiries`). */
  enquiries: Record<ID, EnquiryRecord>;
  /** The public-website sign-off of events (M5.9, the `public_*` columns of `public.events`), by event id. */
  eventPublic: Record<ID, EventPublicRecord>;
}

export type CollectionName = keyof DatabaseCollections;
export type EntityOf<K extends CollectionName> = DatabaseCollections[K][string];

export const COLLECTION_NAMES: CollectionName[] = [
  'users',
  'credentials',
  'members',
  'chapters',
  'roleAssignments',
  'specialAssignments',
  'positionMappings',
  'announcements',
  'announcementReads',
  'events',
  'rsvps',
  'attendance',
  'resources',
  'notifications',
  'messages',
  'auditLog',
  'registryImports',
  'registryImportRows',
  'registryPeople',
  'registryChapterCodes',
  'registryExceptions',
  'registryImportChanges',
  'signupRequests',
  'invitations',
  'onboarding',
  'toursSeen',
  'usageSessions',
  'resourceReviews',
  'parentPosts',
  'usageEvents',
  'questionnaireResponses',
  'questionnaireReviews',
  'tickets',
  'ticketMessages',
  'personRecords',
  'personRestricted',
  'rolloutWaves',
  'memberEnrichment',
  'mailOutbox',
  'duesLedger',
  'donationSessions',
  'donationSubscriptions',
  'donationPayments',
  'donationPreferences',
  'donationReceipts',
  'donationCampaignConsents',
  'pointsLedger',
  'officeTerms',
  'minutes',
  'setupAnswers',
  'setupProgress',
  'conversations',
  'conversationParticipants',
  'chatMessages',
  'userBlocks',
  'groupMutes',
  'messageReports',
  'chatUsers',
  'faqItems',
  'appSettings',
  'comments',
  'postAcks',
  'polls',
  'pollVotes',
  'pushDevices',
  'minorPushControls',
  'obligatoryDayGuides',
  'obligatoryDayIdeas',
  'applications',
  'enquiries',
  'eventPublic',
];

export interface EventPublicRecord {
  /** The event's id. */
  id: ID;
  /** Both null when the event is not on the public website. */
  approvedBy: ID | null;
  approvedAt: ISODateTime | null;
  city: { en: string; bg: string };
  /** What the website showed when it was approved; a different value takes the sign-off away. */
  shown: string;
}

/** An enquiry from the public website (`public.enquiries`): personal data, possibly of a minor. */
export interface EnquiryRecord {
  id: ID;
  enquirer: 'young_man' | 'parent' | 'organisation' | 'other';
  ageBand: '12_13' | '14_17' | '18_21' | null;
  parentEmail: string | null;
  parentPhone: string | null;
  /** Null: "I'm not sure", for the national office. */
  chapterId: ID | null;
  firstName: string;
  lastName: string | null;
  email: string | null;
  phone: string | null;
  message: string | null;
  locale: 'bg' | 'en';
  status: 'new' | 'answered' | 'closed';
  answeredAt: ISODateTime | null;
  answeredBy: ID | null;
  createdAt: ISODateTime;
}

/**
 * A membership application (`public.membership_applications`) with its restricted part
 * (`public.application_restricted`, null once scrubbed). Names and contacts are null once scrubbed.
 */
export interface ApplicationRecord {
  id: ID;
  reference: string;
  chapterId: ID;
  status: ApplicationStatus;
  submittedBy: ApplicationSubmittedBy;
  firstNameEn: string | null;
  middleNameEn: string | null;
  lastNameEn: string | null;
  firstNameBg: string | null;
  lastNameBg: string | null;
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
  parent1Name: string | null;
  parent1Relation: string | null;
  parent1Email: string | null;
  parent1Phone: string | null;
  parent2Name: string | null;
  parent2Relation: string | null;
  parent2Email: string | null;
  parent2Phone: string | null;
  parentConsent: boolean;
  firstReadingOn: ISODate | null;
  secondReadingOn: ISODate | null;
  interviewOn: ISODate | null;
  ballotMinutesId: ID | null;
  ballotResult: ApplicationBallotResult | null;
  decidedBy: ID | null;
  decidedAt: ISODateTime | null;
  initiatedOn: ISODate | null;
  personId: ID | null;
  purgeAfter: ISODate | null;
  restricted: ApplicationRestricted | null;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export interface SessionRecord {
  userId: ID;
  issuedAt: ISODateTime;
  demoOverride: DemoRoleOverride | null;
}

export interface AuthThrottleState {
  failedAttempts: number;
  lockedUntil: ISODateTime | null;
}

export interface PasswordResetRecord {
  userId: ID | null;
  code: string;
  expiresAt: ISODateTime;
}

/** Signup details waiting for the email and phone codes (no account exists yet). */
export interface SignupDraftRecord {
  input: SignupInput;
  /** Always set: the email code is required also for invitations (row S1). */
  emailCode: string | null;
  phoneCode: string;
  expiresAt: ISODateTime;
  /** Wrong code pairs so far; the draft is discarded at the limit. */
  failedAttempts: number;
  /** When the codes were last sent (the resend cooldown, row S7); absent reads as "at creation". */
  lastSentAt?: ISODateTime;
  /** Resends so far (at most three, row S7). */
  resendCount?: number;
}

/** A stored office term (M2e): the domain shape plus who closed it and the closing note. */
export interface OfficeTermRecord extends OfficeTerm {
  closedBy: ID | null;
  closeNote: string | null;
}

export interface MinutesAttendanceRecord {
  id: ID;
  personId: ID | null;
  userId: ID | null;
  visitorName: string | null;
  visitorChapter: string | null;
  group: MinutesGroup;
  jurisdiction: string | null;
  status: MinutesAttendanceStatus;
  excuseApprovedBy: ID | null;
  excuseNote: string | null;
}

/** Minutes with their stations, attendance, decisions and ballot embedded (one SQL row plus children). */
export interface MinutesRecord {
  id: ID;
  chapterId: ID;
  number: number;
  year: number;
  meetingDate: ISODate;
  place: string;
  eventId: ID | null;
  openedInitiatoryAt: string | null;
  openedDemolayAt: string | null;
  closedAt: string | null;
  visitorsWelcomedBy: string | null;
  agenda: MinutesAgenda;
  money: MinutesMoney;
  status: MinutesStatus;
  draftedBy: ID;
  submittedAt: ISODateTime | null;
  approvedBy: ID | null;
  approvedAt: ISODateTime | null;
  returnNote: string | null;
  resourceId: ID | null;
  stations: MinutesStationInput[];
  attendance: MinutesAttendanceRecord[];
  decisions: Array<MinutesDecisionInput & { id: ID }>;
  ballot: Array<MinutesBallotInput & { id: ID }>;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export interface SetupAnswerRecord {
  id: ID;
  chapterId: ID;
  answeredBy: ID;
  kind: SetupAnswerKind;
  officeCode: string | null;
  personId: ID | null;
  userId: ID | null;
  answer: SetupAnswerValue;
  startsOn: ISODate | null;
  status: SetupAnswerStatus;
  termId: ID | null;
  reviewedBy: ID | null;
  createdAt: ISODateTime;
}

/** id = `<userId>:<chapterId>`. */
export interface SetupProgressRecord {
  id: ID;
  userId: ID;
  chapterId: ID;
  deferrals: number;
  completedAt: ISODateTime | null;
}

/** One person's answers about one chapter (id = `<userId>:<chapterId>`). */
export interface QuestionnaireResponseRecord {
  id: ID;
  userId: ID;
  chapterId: ID;
  input: QuestionnaireInput;
  updatedAt: ISODateTime;
}

/** The administrator's "reviewed" mark (id = chapterId). */
export interface QuestionnaireReviewRecord {
  id: ID;
  reviewedAt: ISODateTime;
  reviewedBy: ID;
}

/** Singleton values (not collections). */
export interface DatabaseMeta {
  session: SessionRecord | null;
  authThrottle: AuthThrottleState;
  /** Keyed by normalised identifier (username). */
  passwordResets: Record<string, PasswordResetRecord>;
  /** Keyed by signup id. */
  signupDrafts: Record<string, SignupDraftRecord>;
  /** The beta chapter questionnaire switch (the database setting `chapter_questionnaire`); off by default. */
  chapterQuestionnaireOn: boolean;
  /** Salt of the mock identity key (see `identityKey`); never written to the audit log. */
  registrySalt: string;
  /** ISO time the data was seeded (seeds may compute relative dates from it). */
  seededAt: ISODateTime;
}

export interface DatabaseState {
  collections: DatabaseCollections;
  meta: DatabaseMeta;
}

export function emptyCollections(): DatabaseCollections {
  return {
    users: {},
    credentials: {},
    members: {},
    chapters: {},
    roleAssignments: {},
    specialAssignments: {},
    positionMappings: {},
    announcements: {},
    announcementReads: {},
    events: {},
    rsvps: {},
    attendance: {},
    resources: {},
    notifications: {},
    messages: {},
    auditLog: {},
    registryImports: {},
    registryImportRows: {},
    registryPeople: {},
    registryChapterCodes: {},
    registryExceptions: {},
    registryImportChanges: {},
    signupRequests: {},
    invitations: {},
    onboarding: {},
    toursSeen: {},
    usageSessions: {},
    resourceReviews: {},
    parentPosts: {},
    usageEvents: {},
    questionnaireResponses: {},
    questionnaireReviews: {},
    tickets: {},
    ticketMessages: {},
    personRecords: {},
    personRestricted: {},
    rolloutWaves: {},
    memberEnrichment: {},
    mailOutbox: {},
    duesLedger: {},
    donationSessions: {},
    donationSubscriptions: {},
    donationPayments: {},
    donationPreferences: {},
    donationReceipts: {},
    donationCampaignConsents: {},
    pointsLedger: {},
    officeTerms: {},
    minutes: {},
    setupAnswers: {},
    setupProgress: {},
    conversations: {},
    conversationParticipants: {},
    chatMessages: {},
    userBlocks: {},
    groupMutes: {},
    messageReports: {},
    chatUsers: {},
    faqItems: {},
    appSettings: {},
    comments: {},
    postAcks: {},
    polls: {},
    pollVotes: {},
    pushDevices: {},
    minorPushControls: {},
    obligatoryDayGuides: {},
    obligatoryDayIdeas: {},
    applications: {},
    enquiries: {},
    eventPublic: {},
  };
}

export function defaultMeta(seededAt: ISODateTime): DatabaseMeta {
  return {
    session: null,
    authThrottle: { failedAttempts: 0, lockedUntil: null },
    passwordResets: {},
    signupDrafts: {},
    chapterQuestionnaireOn: false,
    registrySalt: 'mock-registry-salt',
    seededAt,
  };
}
