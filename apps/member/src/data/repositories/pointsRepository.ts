import type {
  EventPointsActivity,
  ID,
  ISODate,
  PointsActivityCode,
  PointsCatalogueInput,
  PointsCategory,
  PointsCategoryCode,
  PointsChapterTable,
  PointsConsole,
  PointsCycles,
  PointsEntry,
  PointsEventActivity,
  PointsInactiveRow,
  PointsLeadLag,
  PointsMyRole,
  PointsNationalRow,
  PointsPerson,
  PointsProposal,
  PointsProposalInput,
  PointsStatus,
  PointsSuggestion,
  PointsTactic,
  PointsTermSummary,
  PointsWeekPlan,
} from '@/domain';

/**
 * Brothers' points (M2k). SQL (band 99, `20260101995NNN`) is the source of truth; the mock repeats
 * every rule in the same order with the same error class and key (`pointsDb.errors.*`). Every call
 * but `status` refuses with ForbiddenError `pointsDb.errors.disabled` while the feature is off.
 */
export interface PointsRepository {
  /** POST rpc/points_status — is the feature switched on? Any signed-in member. */
  status(): Promise<PointsStatus>;

  /** POST rpc/points_set_enabled — the switch; points.admin; audited (setting.changed). */
  setEnabled(enabled: boolean): Promise<PointsStatus>;

  /** POST rpc/points_catalogue — the activity list with points (exceptional included, inactive too). */
  catalogue(): Promise<PointsCategory[]>;

  /** POST rpc/points_catalogue_set — points.admin; takes effect for new entries; audited. */
  setCatalogue(
    code: PointsCategoryCode,
    input: PointsCatalogueInput,
    reason: string,
  ): Promise<PointsCategory>;

  /** POST rpc/points_chapter_table — every brother's totals, by name; `points.read` at the chapter. */
  chapterTable(chapterId: ID, termId?: ID | null): Promise<PointsChapterTable>;

  /**
   * POST rpc/points_person — a brother's entries. `subjectId` null: the caller's own page; an account id
   * (a parent's linked child) resolves to the brother's subject key. Readers:
   * the brother, a linked parent, a chapter reader, the four, the Chairman, the sysadmin.
   */
  person(subjectId: ID | null, termId?: ID | null): Promise<PointsPerson>;

  /** POST rpc/points_chapter_terms — one summary per MC term. */
  chapterTerms(chapterId: ID): Promise<PointsTermSummary[]>;

  /** POST rpc/points_national_overview — per chapter, no names; national readers and the sysadmin. */
  nationalOverview(): Promise<PointsNationalRow[]>;

  /**
   * POST rpc/points_my_role — the caller's capacities in the chapter, the Chairman and sysadmin flags; any signed-in
   * member (empty for a plain brother, never `notOfficer`). The pages ask this before opening the console.
   */
  myRole(chapterId: ID): Promise<PointsMyRole>;

  /** POST rpc/points_console — the caller's capacities and the officers' data; the four, the Chairman, the sysadmin. */
  console(chapterId: ID): Promise<PointsConsole>;

  /** POST rpc/points_suggestions — organisers, approved library items, held events with no sheet. */
  suggestions(chapterId: ID): Promise<PointsSuggestion[]>;

  /** POST rpc/points_record — one of the four records a catalogue activity; never for himself; audited. */
  record(input: {
    subjectId: ID;
    categoryCode: PointsActivityCode;
    activityDate: ISODate;
    reason: string;
  }): Promise<PointsEntry>;

  /** POST rpc/points_award_discretion — the MC alone, 1 to 30, with a reason; never for himself; audited. */
  awardDiscretion(input: {
    subjectId: ID;
    points: number;
    activityDate: ISODate;
    reason: string;
  }): Promise<PointsEntry>;

  /** POST rpc/points_reverse — one of the four, an entry of an open month, never about himself; audited. */
  reverse(entryId: ID, reason: string): Promise<PointsEntry>;

  /** POST rpc/points_proposals — the chapter's proposals, open first. */
  proposals(chapterId: ID): Promise<PointsProposal[]>;

  /** POST rpc/points_propose — an exceptional credit or an after-close change; the opener's approve. */
  propose(input: PointsProposalInput): Promise<PointsProposal>;

  /** POST rpc/points_vote — approve or reject in the caller's seat; a sysadmin names the vacant seat. */
  vote(
    proposalId: ID,
    vote: 'approve' | 'reject',
    options?: { seat?: 'mc' | 'sc' | 'jc' | 'scribe'; reason?: string },
  ): Promise<PointsProposal>;

  /** POST rpc/points_withdraw — the proposer, while open. */
  withdraw(proposalId: ID): Promise<PointsProposal>;

  /** POST rpc/points_close_month — the MC; an ended month, in order; audited. */
  closeMonth(chapterId: ID, month: ISODate): Promise<PointsConsole>;

  /** POST rpc/points_admin_apply — the sysadmin applies an after-close change alone; audited. */
  adminApply(input: PointsProposalInput): Promise<PointsEntry>;

  /** POST rpc/points_inactive — no attendance in 42 days; the four, the Chairman, the sysadmin. */
  inactive(chapterId: ID): Promise<PointsInactiveRow[]>;

  /** POST rpc/points_inactive_reached — hides the brother for 14 days; audited as a read. */
  markContacted(subjectId: ID): Promise<void>;

  /** POST rpc/points_week_plan — the week's tactics; the four and the Chairman. */
  weekPlan(chapterId: ID, weekStart: ISODate): Promise<PointsWeekPlan>;

  /** POST rpc/points_plan_set — the MC alone; audited with counts, never the text. */
  setWeekPlan(chapterId: ID, weekStart: ISODate, tactics: PointsTactic[]): Promise<PointsWeekPlan>;

  /** POST rpc/points_cycles — the cycle bar and the weekly percentages; every chapter reader. */
  cycles(chapterId: ID): Promise<PointsCycles>;

  /** POST rpc/points_lead_lag — the lead and lag indicators; the four and the Chairman. */
  leadLag(chapterId: ID): Promise<PointsLeadLag>;

  /** POST rpc/event_points_activity — the event editor's field. */
  eventActivity(eventId: ID): Promise<EventPointsActivity>;

  /** POST rpc/event_points_activity_set — whoever may update the event, until its sheet has a row. */
  setEventActivity(eventId: ID, activity: PointsEventActivity | null): Promise<EventPointsActivity>;
}
