import { z } from 'zod';

import {
  POINTS_ACTIVITY_CODES,
  POINTS_CAPACITIES,
  POINTS_EVENT_ACTIVITIES,
  POINTS_SOURCES,
} from '@/domain';

/**
 * Brothers' points contracts (M2k, band 99). Strict zod schemas the shape check parses RPC output with and the
 * Supabase adapter checks results against. Scoring is open: entries carry their reason for every reader of the
 * chapter (owner answer Q10); the national overview carries no brother.
 */

const id = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const isoDateTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
const localized = z.strictObject({ en: z.string(), bg: z.string() });
const count = z.number().int().min(0);
const ratio = z.number().min(0).max(1).nullable();

const activityCode = z.enum(POINTS_ACTIVITY_CODES);
const categoryCode = z.enum([...POINTS_ACTIVITY_CODES, 'discretion', 'exceptional']);
const capacity = z.enum(POINTS_CAPACITIES);
const voteCapacity = z.enum([...POINTS_CAPACITIES, 'chairman', 'sysadmin']);
const fourCycles = z.tuple([
  z.number().int(),
  z.number().int(),
  z.number().int(),
  z.number().int(),
]);

/** `points_status()`, `points_set_enabled(enabled)`. */
export const pointsStatusSchema = z.strictObject({ enabled: z.boolean() });

/** A catalogue row (`points_catalogue()`, `points_catalogue_set`). */
export const pointsCategorySchema = z.strictObject({
  code: categoryCode,
  name: localized,
  basePoints: z.number().int().min(1).max(100),
  official: z.boolean(),
  source: z.enum(['auto', 'recorded']),
  sortOrder: z.number().int(),
  active: z.boolean(),
});
export const pointsCatalogueSchema = z.array(pointsCategorySchema);

const termFields = {
  id,
  chapterId: id,
  mcName: localized.nullable(),
  startsOn: isoDate,
  endsOn: isoDate,
  closedOn: isoDate.nullable(),
  current: z.boolean(),
};
export const pointsTermSchema = z.strictObject(termFields);
export const pointsTermHeaderSchema = z.strictObject({
  ...termFields,
  cycle: z.number().int().min(1).max(4).nullable(),
  week: z.number().int().min(1).max(13).nullable(),
});

/** `points_chapter_table(chapter, term)`: ordered by name, never ranked. */
export const pointsChapterTableSchema = z.strictObject({
  chapterId: id,
  term: pointsTermHeaderSchema.nullable(),
  chapterTotal: z.number().int(),
  rows: z.array(
    z.strictObject({
      subjectId: id,
      displayName: localized,
      total: z.number().int(),
      official: z.number().int(),
      unofficial: z.number().int(),
      byCategory: z.record(z.string(), z.number().int()),
    }),
  ),
});

/** One ledger row (`points_record`, `points_award_discretion`, `points_reverse`, `points_admin_apply`). */
export const pointsEntrySchema = z.strictObject({
  id,
  kind: z.enum(['award', 'reversal']),
  categoryCode,
  activityDate: isoDate,
  bookedMonth: isoDate,
  cycle: z.number().int().min(1).max(4),
  basePoints: z.number().int().min(1),
  multiplier: z.union([z.literal(1), z.literal(2)]),
  points: z.number().int().min(1),
  source: z.enum(POINTS_SOURCES),
  giverCapacity: voteCapacity.nullable(),
  reason: z.string().nullable(),
  reversesId: id.nullable(),
  reversed: z.boolean(),
  createdAt: isoDateTime,
});

/** `points_person(subject, term)`. */
export const pointsPersonSchema = z.strictObject({
  subjectId: id,
  displayName: localized,
  chapterId: id,
  term: pointsTermSchema.nullable(),
  total: z.number().int(),
  officialBase: z.number().int(),
  official: z.number().int(),
  unofficial: z.number().int(),
  cycles: fourCycles,
  entries: z.array(pointsEntrySchema),
});

/** `points_chapter_terms(chapter)`: one card per MC term. */
export const pointsTermSummarySchema = z.strictObject({
  ...termFields,
  total: z.number().int(),
  scoredBrothers: count,
  averagePerBrother: z.number().nullable(),
  officialAttendanceRate: ratio,
  cycles: fourCycles,
  executionAverage: ratio,
});
export const pointsChapterTermsSchema = z.array(pointsTermSummarySchema);

/** `points_national_overview()`: per chapter, no brother. */
export const pointsNationalOverviewSchema = z.array(
  z.strictObject({
    chapterId: id,
    chapterName: localized,
    termId: id.nullable(),
    total: z.number().int(),
    averagePerBrother: z.number().nullable(),
    officialAttendanceRate: ratio,
    executionAverage: ratio,
  }),
);

/** `points_my_role(chapter)`: the caller's own role in the chapter's points; never refuses a plain brother. */
export const pointsMyRoleSchema = z.strictObject({
  chapterId: id,
  capacities: z.array(capacity),
  isChairman: z.boolean(),
  isSysadmin: z.boolean(),
});

/** `points_console(chapter)`, `points_close_month(chapter, month)`. */
export const pointsConsoleSchema = z.strictObject({
  chapterId: id,
  capacities: z.array(capacity),
  isChairman: z.boolean(),
  isSysadmin: z.boolean(),
  term: pointsTermHeaderSchema.nullable(),
  brothers: z.array(
    z.strictObject({ subjectId: id, displayName: localized, capacities: z.array(capacity) }),
  ),
  months: z.array(
    z.strictObject({
      month: isoDate,
      state: z.enum(['open', 'closed', 'future']),
      closedAt: isoDateTime.nullable(),
      entries: count,
      brothers: count,
      total: z.number().int(),
      closable: z.boolean(),
    }),
  ),
  awardsByGiver: z.array(
    z.strictObject({
      month: isoDate,
      capacity: voteCapacity,
      source: z.enum(POINTS_SOURCES),
      entries: count,
      points: z.number().int(),
    }),
  ),
  vacant: z.array(capacity),
});

/** `points_suggestions(chapter)`. */
export const pointsSuggestionsSchema = z.array(
  z.strictObject({
    kind: z.enum(['organiser', 'library', 'no_sheet']),
    subjectId: id.nullable(),
    displayName: localized.nullable(),
    categoryCode: activityCode,
    activityDate: isoDate,
    title: localized,
    refId: id,
  }),
);

const voteSchema = z.strictObject({
  capacity: voteCapacity,
  seat: capacity,
  vote: z.enum(['approve', 'reject']),
  votedAt: isoDateTime,
});

/** A proposal (`points_propose`, `points_vote`, `points_withdraw`, each row of `points_proposals`). */
export const pointsProposalSchema = z.strictObject({
  id,
  chapterId: id,
  subjectId: id,
  displayName: localized,
  kind: z.enum(['exceptional', 'after_close_award', 'after_close_reversal']),
  categoryCode,
  points: z.number().int().min(1),
  reason: z.string(),
  activityDate: isoDate,
  reversesId: id.nullable(),
  proposerCapacity: voteCapacity,
  state: z.enum(['open', 'approved', 'rejected', 'withdrawn', 'expired']),
  createdAt: isoDateTime,
  decidedAt: isoDateTime.nullable(),
  seats: z.array(
    z.strictObject({
      seat: capacity,
      vote: voteSchema.nullable(),
      standIn: z.enum(['chairman', 'sysadmin']).nullable(),
    }),
  ),
  mySeat: capacity.nullable(),
  mine: z.boolean(),
});
export const pointsProposalsSchema = z.array(pointsProposalSchema);

/** `points_inactive(chapter)`: officers only. */
export const pointsInactiveSchema = z.array(
  z.strictObject({ subjectId: id, displayName: localized, lastPresent: isoDate.nullable() }),
);

/** `points_inactive_reached(subject)`. */
export const pointsContactedSchema = z.strictObject({ subjectId: id, contactedOn: isoDate });

/** `points_week_plan(chapter, week)`, `points_plan_set`. */
export const pointsWeekPlanSchema = z.strictObject({
  chapterId: id,
  weekStart: isoDate,
  tactics: z.array(
    z.strictObject({
      id: z.string().min(1).max(40),
      text: z.string().min(1).max(140),
      done: z.boolean(),
    }),
  ),
  score: ratio,
  editable: z.boolean(),
  doneEditable: z.boolean(),
  updatedAt: isoDateTime.nullable(),
});

/** `points_cycles(chapter)`. */
export const pointsCyclesSchema = z.strictObject({
  chapterId: id,
  term: pointsTermHeaderSchema.nullable(),
  weeks: z.array(
    z.strictObject({
      weekStart: isoDate,
      cycle: z.number().int().min(1).max(4),
      week: z.number().int().min(1).max(13),
      score: ratio,
    }),
  ),
  cycles: z.array(
    z.strictObject({
      cycle: z.number().int().min(1).max(4),
      executionAverage: ratio,
      total: z.number().int(),
    }),
  ),
});

const leadLagValues = z.strictObject({
  executionAverage: ratio,
  officialAttendanceRate: ratio,
  eventsHeld: count,
  eventsPlanned: count,
  contacted: count,
  points: z.number().int(),
  averagePerBrother: z.number().nullable(),
  activeBrothers: count,
  newInitiates: count,
});

/** `points_lead_lag(chapter)`. */
export const pointsLeadLagSchema = z.strictObject({
  chapterId: id,
  cycle: z.number().int().min(1).max(4).nullable(),
  current: leadLagValues,
  previous: leadLagValues.nullable(),
});

/** `event_points_activity(event)`, `event_points_activity_set`. */
export const eventPointsActivitySchema = z.strictObject({
  eventId: id,
  activity: z.enum(POINTS_EVENT_ACTIVITIES).nullable(),
  effective: z.enum([...POINTS_ACTIVITY_CODES, 'none']),
  points: count,
  locked: z.boolean(),
});

/** `service_points_nightly()` (service role). */
export const pointsNightlySchema = z.strictObject({
  enabled: z.boolean(),
  resynced: count,
  expired: count,
  closed: count,
  purged: count,
});
