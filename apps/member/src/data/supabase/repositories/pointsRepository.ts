import {
  eventPointsActivitySchema,
  pointsCatalogueSchema,
  pointsCategorySchema,
  pointsChapterTableSchema,
  pointsChapterTermsSchema,
  pointsConsoleSchema,
  pointsContactedSchema,
  pointsCyclesSchema,
  pointsEntrySchema,
  pointsInactiveSchema,
  pointsLeadLagSchema,
  pointsMyRoleSchema,
  pointsNationalOverviewSchema,
  pointsPersonSchema,
  pointsProposalSchema,
  pointsProposalsSchema,
  pointsStatusSchema,
  pointsSuggestionsSchema,
  pointsWeekPlanSchema,
} from '@db/contracts/points';

import { NotFoundError } from '@/data/errors';
import type { PointsRepository } from '@/data/repositories';
import type { PointsProposalInput } from '@/domain';

import { isUuid } from '../dto';
import { callRpc, type SupabaseDeps } from '../rpc';

/**
 * Brothers' points (M2k): the Supabase implementation over the band-99 functions. SQL applies every rule (the switch,
 * the four, the Chairman's stand-in, the monthly close); the adapter passes the arguments and checks the contract.
 */
export function createSupabasePointsRepository(deps: SupabaseDeps): PointsRepository {
  const chapterEntity = (id: string) => ({ type: 'chapter' as const, id });
  const entryEntity = (id: string) => ({ type: 'points_entry' as const, id });
  const proposalEntity = (id: string) => ({ type: 'points_proposal' as const, id });
  const personEntity = (id: string) => ({ type: 'person' as const, id });
  const eventEntity = (id: string) => ({ type: 'event' as const, id });

  const guard = (id: string | null | undefined, entity: { type: string; id: string }) => {
    if (id != null && !isUuid(id)) throw new NotFoundError(entity.type, entity.id);
  };

  const proposalInput = (input: PointsProposalInput) => ({
    subjectId: input.subjectId,
    points: input.points ?? null,
    categoryCode: input.categoryCode ?? null,
    activityDate: input.activityDate,
    reason: input.reason,
    reversesId: input.reversesId ?? null,
  });

  return {
    status: () => callRpc(deps, 'points_status', {}, { contract: pointsStatusSchema }),

    setEnabled: (enabled) =>
      callRpc(
        deps,
        'points_set_enabled',
        { p_enabled: enabled },
        { audited: true, contract: pointsStatusSchema },
      ),

    catalogue: () => callRpc(deps, 'points_catalogue', {}, { contract: pointsCatalogueSchema }),

    setCatalogue: (code, input, reason) =>
      callRpc(
        deps,
        'points_catalogue_set',
        { p_code: code, p_input: input, p_reason: reason },
        { audited: true, contract: pointsCategorySchema },
      ),

    async chapterTable(chapterId, termId) {
      guard(chapterId, chapterEntity(chapterId));
      guard(termId, chapterEntity(chapterId));
      return callRpc(
        deps,
        'points_chapter_table',
        { p_chapter: chapterId, p_term: termId ?? null },
        { entity: chapterEntity(chapterId), contract: pointsChapterTableSchema },
      );
    },

    async person(subjectId, termId) {
      guard(subjectId, personEntity(subjectId ?? ''));
      guard(termId, personEntity(subjectId ?? ''));
      return callRpc(
        deps,
        'points_person',
        { p_subject: subjectId, p_term: termId ?? null },
        { entity: personEntity(subjectId ?? ''), contract: pointsPersonSchema },
      );
    },

    async chapterTerms(chapterId) {
      guard(chapterId, chapterEntity(chapterId));
      return callRpc(
        deps,
        'points_chapter_terms',
        { p_chapter: chapterId },
        { entity: chapterEntity(chapterId), contract: pointsChapterTermsSchema },
      );
    },

    nationalOverview: () =>
      callRpc(deps, 'points_national_overview', {}, { contract: pointsNationalOverviewSchema }),

    async myRole(chapterId) {
      guard(chapterId, chapterEntity(chapterId));
      return callRpc(
        deps,
        'points_my_role',
        { p_chapter: chapterId },
        { entity: chapterEntity(chapterId), contract: pointsMyRoleSchema },
      );
    },

    async console(chapterId) {
      guard(chapterId, chapterEntity(chapterId));
      return callRpc(
        deps,
        'points_console',
        { p_chapter: chapterId },
        { entity: chapterEntity(chapterId), contract: pointsConsoleSchema },
      );
    },

    async suggestions(chapterId) {
      guard(chapterId, chapterEntity(chapterId));
      return callRpc(
        deps,
        'points_suggestions',
        { p_chapter: chapterId },
        { entity: chapterEntity(chapterId), contract: pointsSuggestionsSchema },
      );
    },

    async record(input) {
      guard(input.subjectId, personEntity(input.subjectId));
      return callRpc(
        deps,
        'points_record',
        {
          p_subject: input.subjectId,
          p_category: input.categoryCode,
          p_activity_date: input.activityDate,
          p_reason: input.reason,
        },
        { audited: true, entity: personEntity(input.subjectId), contract: pointsEntrySchema },
      );
    },

    async awardDiscretion(input) {
      guard(input.subjectId, personEntity(input.subjectId));
      return callRpc(
        deps,
        'points_award_discretion',
        {
          p_subject: input.subjectId,
          p_points: input.points,
          p_reason: input.reason,
          p_activity_date: input.activityDate,
        },
        { audited: true, entity: personEntity(input.subjectId), contract: pointsEntrySchema },
      );
    },

    async reverse(entryId, reason) {
      guard(entryId, entryEntity(entryId));
      return callRpc(
        deps,
        'points_reverse',
        { p_entry: entryId, p_reason: reason },
        { audited: true, entity: entryEntity(entryId), contract: pointsEntrySchema },
      );
    },

    async proposals(chapterId) {
      guard(chapterId, chapterEntity(chapterId));
      return callRpc(
        deps,
        'points_proposals',
        { p_chapter: chapterId },
        { entity: chapterEntity(chapterId), contract: pointsProposalsSchema },
      );
    },

    async propose(input) {
      guard(input.subjectId, personEntity(input.subjectId));
      guard(input.reversesId, entryEntity(input.reversesId ?? ''));
      return callRpc(
        deps,
        'points_propose',
        { p_input: proposalInput(input) },
        { audited: true, entity: personEntity(input.subjectId), contract: pointsProposalSchema },
      );
    },

    async vote(proposalId, vote, options) {
      guard(proposalId, proposalEntity(proposalId));
      return callRpc(
        deps,
        'points_vote',
        {
          p_proposal: proposalId,
          p_vote: vote,
          p_seat: options?.seat ?? null,
          p_reason: options?.reason ?? null,
        },
        { audited: true, entity: proposalEntity(proposalId), contract: pointsProposalSchema },
      );
    },

    async withdraw(proposalId) {
      guard(proposalId, proposalEntity(proposalId));
      return callRpc(
        deps,
        'points_withdraw',
        { p_proposal: proposalId },
        { audited: true, entity: proposalEntity(proposalId), contract: pointsProposalSchema },
      );
    },

    async closeMonth(chapterId, month) {
      guard(chapterId, chapterEntity(chapterId));
      return callRpc(
        deps,
        'points_close_month',
        { p_chapter: chapterId, p_month: month },
        { audited: true, entity: chapterEntity(chapterId), contract: pointsConsoleSchema },
      );
    },

    async adminApply(input) {
      guard(input.subjectId, personEntity(input.subjectId));
      guard(input.reversesId, entryEntity(input.reversesId ?? ''));
      return callRpc(
        deps,
        'points_admin_apply',
        { p_input: proposalInput(input) },
        { audited: true, entity: personEntity(input.subjectId), contract: pointsEntrySchema },
      );
    },

    async inactive(chapterId) {
      guard(chapterId, chapterEntity(chapterId));
      return callRpc(
        deps,
        'points_inactive',
        { p_chapter: chapterId },
        { entity: chapterEntity(chapterId), contract: pointsInactiveSchema },
      );
    },

    async markContacted(subjectId) {
      guard(subjectId, personEntity(subjectId));
      await callRpc(
        deps,
        'points_inactive_reached',
        { p_subject: subjectId },
        { audited: true, entity: personEntity(subjectId), contract: pointsContactedSchema },
      );
    },

    async weekPlan(chapterId, weekStart) {
      guard(chapterId, chapterEntity(chapterId));
      return callRpc(
        deps,
        'points_week_plan',
        { p_chapter: chapterId, p_week_start: weekStart },
        { entity: chapterEntity(chapterId), contract: pointsWeekPlanSchema },
      );
    },

    async setWeekPlan(chapterId, weekStart, tactics) {
      guard(chapterId, chapterEntity(chapterId));
      return callRpc(
        deps,
        'points_plan_set',
        { p_chapter: chapterId, p_week_start: weekStart, p_tactics: tactics },
        { audited: true, entity: chapterEntity(chapterId), contract: pointsWeekPlanSchema },
      );
    },

    async cycles(chapterId) {
      guard(chapterId, chapterEntity(chapterId));
      return callRpc(
        deps,
        'points_cycles',
        { p_chapter: chapterId },
        { entity: chapterEntity(chapterId), contract: pointsCyclesSchema },
      );
    },

    async leadLag(chapterId) {
      guard(chapterId, chapterEntity(chapterId));
      return callRpc(
        deps,
        'points_lead_lag',
        { p_chapter: chapterId },
        { entity: chapterEntity(chapterId), contract: pointsLeadLagSchema },
      );
    },

    async eventActivity(eventId) {
      guard(eventId, eventEntity(eventId));
      return callRpc(
        deps,
        'event_points_activity',
        { p_event: eventId },
        { entity: eventEntity(eventId), contract: eventPointsActivitySchema },
      );
    },

    async setEventActivity(eventId, activity) {
      guard(eventId, eventEntity(eventId));
      return callRpc(
        deps,
        'event_points_activity_set',
        { p_event: eventId, p_activity: activity },
        { audited: true, entity: eventEntity(eventId), contract: eventPointsActivitySchema },
      );
    },
  };
}
