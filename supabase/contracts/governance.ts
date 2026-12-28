import { z } from 'zod';

/**
 * Chapter governance contracts (M2e.1, band 94): the zod schemas the shape check parses the governance RPCs
 * with. M2e.2's mock and the later Supabase adapters use exactly these RPC names, argument keys and shapes.
 *
 * Offices (all `authenticated`; reads gated by chapter.read, history and basis by office.record or admin):
 *  - chapter_officers(p_chapter) -> chapterOfficersSchema
 *  - list_office_terms(p_chapter, p_office?, p_include_ended?) -> officeTermListSchema
 *  - record_office(p_chapter, p_office, p_person, p_user, p_starts_on, p_basis 'minutes' | 'admin', p_minutes,
 *    p_reason, p_request_id) -> recordOfficeResultSchema
 *  - end_office(p_term, p_reason resigned|removed|vacated_absence|other, p_note, p_minutes, p_request_id) -> officeTermSchema
 *  - correct_office_term(p_term, p_starts_on?, p_closed_on?, p_reason, p_request_id) -> officeTermSchema (sysadmin)
 * Minutes:
 *  - list_minutes(p_chapter?, p_status?) -> minutesListSchema; get_minutes(p_id) -> minutesSchema
 *  - save_minutes(p_id?, p_chapter, p_data jsonb, p_request_id) -> minutesSchema
 *  - submit_minutes / return_minutes(p_id, p_note) / reopen_minutes(p_id, p_reason) -> minutesSchema
 *  - approve_minutes(p_id, p_request_id) -> approveMinutesResultSchema
 *  - approve_excuse(p_attendance, p_note, p_request_id); office_absence_flags(p_chapter) -> absenceFlagsSchema
 * About your chapter (chapter.setup.answer):
 *  - chapter_setup_gaps(p_chapter) -> chapterSetupGapsSchema
 *  - answer_chapter_setup(p_chapter, p_answers [{kind, officeCode?, personId?, userId?, answer, startsOn?}],
 *    p_request_id) -> setupAnswer[]; review_chapter_setup(p_answer, 'apply' | 'reject', p_request_id) -> setupAnswer
 *  - chapter_setup_defer(p_chapter) -> setupProgressSchema
 * Service: office_sweep() -> { closed, chapters } (service_role only).
 * No result holds contact data; candidate names appear only in `ballot`, for minutes.ballot.read holders.
 */

const localized = z.strictObject({ en: z.string(), bg: z.string() });
const iso = z.string();
const day = z.string();

export const officeTermStateSchema = z.enum(['current', 'holding_over', 'ended']);
export const officeBasisSchema = z.enum(['minutes', 'gap_answer', 'admin']);
export const officeCloseReasonSchema = z.enum([
  'succeeded',
  'resigned',
  'vacated_absence',
  'aged_out',
  'removed',
  'ineligible',
  'correction',
  'other',
]);

export const officeHolderSchema = z.strictObject({
  personId: z.guid().nullable(),
  userId: z.guid().nullable(),
  displayName: localized,
  hasAccount: z.boolean(),
});

export const officeTermSchema = z.strictObject({
  id: z.guid(),
  chapterId: z.guid().nullable(),
  officeCode: z.string(),
  state: officeTermStateSchema,
  holder: officeHolderSchema,
  startsOn: day,
  endsOn: day,
  closedOn: day.nullable(),
  closeReason: officeCloseReasonSchema.nullable(),
  basis: officeBasisSchema.nullable(),
  minutesId: z.guid().nullable(),
  recordedBy: z.strictObject({ id: z.guid(), displayName: localized }).nullable(),
});

export const officeTermListSchema = z.array(officeTermSchema);

export const chapterOfficersSchema = z.strictObject({
  chapterId: z.guid(),
  canSeeHistory: z.boolean(),
  slots: z.array(z.strictObject({ officeCode: z.string(), term: officeTermSchema.nullable() })),
});

export const recordOfficeResultSchema = z.strictObject({
  term: officeTermSchema,
  closedTermId: z.guid().nullable(),
  projectedRole: z.string().nullable(),
  closedManualRoleIds: z.array(z.guid()),
});

export const minutesStatusSchema = z.enum(['draft', 'submitted', 'approved']);
const ballotCounts = z.strictObject({
  elected: z.number(),
  deferred: z.number(),
  rejected: z.number(),
});

export const minutesListSchema = z.array(
  z.strictObject({
    id: z.guid(),
    chapterId: z.guid(),
    number: z.number(),
    year: z.number(),
    meetingDate: day,
    status: minutesStatusSchema,
    submittedAt: iso.nullable(),
    approvedAt: iso.nullable(),
    ballotCounts,
  }),
);

export const minutesSchema = z.strictObject({
  id: z.guid(),
  chapterId: z.guid(),
  number: z.number(),
  year: z.number(),
  meetingDate: day,
  place: z.string().nullable(),
  eventId: z.guid().nullable(),
  openedInitiatoryAt: z.string().nullable(),
  openedDemolayAt: z.string().nullable(),
  closedAt: z.string().nullable(),
  visitorsWelcomedBy: z.string().nullable(),
  agenda: z.record(z.string(), z.unknown()),
  money: z.strictObject({
    currency: z.string(),
    openingBalanceCents: z.number().nullable(),
    receivedCents: z.number().nullable(),
    spentCents: z.number().nullable(),
    balanceCents: z.number().nullable(),
    balanceOn: day.nullable(),
    balanceDiffers: z.boolean().nullable(),
  }),
  ballotCounts,
  ballot: z
    .array(
      z.strictObject({
        id: z.guid(),
        candidateName: z.string(),
        reading: z.enum(['first', 'second', 'vote']),
        result: z.enum(['elected', 'deferred', 'rejected']).nullable(),
      }),
    )
    .nullable(),
  status: minutesStatusSchema,
  draftedBy: officeHolderSchema.nullable(),
  submittedAt: iso.nullable(),
  approvedBy: officeHolderSchema.nullable(),
  approvedAt: iso.nullable(),
  returnNote: z.string().nullable(),
  resourceId: z.guid().nullable(),
  stations: z.array(
    z.strictObject({ officeCode: z.string(), person: officeHolderSchema.nullable() }),
  ),
  attendance: z.array(
    z.strictObject({
      id: z.guid(),
      group: z.string(),
      person: officeHolderSchema.nullable(),
      visitor: z.strictObject({ name: z.string(), chapter: z.string().nullable() }).nullable(),
      jurisdiction: z.string().nullable(),
      status: z.enum(['present', 'absent', 'excused']),
      excuseApproved: z.boolean(),
    }),
  ),
  decisions: z.array(
    z.strictObject({
      id: z.guid(),
      officeCode: z.string(),
      person: officeHolderSchema.nullable(),
      kind: z.enum(['elected', 'appointed', 'resigned', 'vacated']),
    }),
  ),
});

export const approveMinutesResultSchema = z.strictObject({
  minutes: minutesSchema,
  mirrored: z.number(),
  differences: z.array(z.unknown()),
});

export const absenceFlagsSchema = z.array(
  z.strictObject({
    termId: z.guid(),
    officeCode: z.string(),
    count: z.number(),
    minutesIds: z.array(z.guid()),
  }),
);

export const setupProgressSchema = z.strictObject({
  deferrals: z.number(),
  completedAt: iso.nullable(),
});

export const setupAnswerSchema = z.strictObject({
  id: z.guid(),
  chapterId: z.guid(),
  kind: z.enum(['office_holder', 'person_active']),
  officeCode: z.string().nullable(),
  person: officeHolderSchema.nullable(),
  answer: z.enum(['person', 'vacant', 'unknown', 'active', 'inactive']),
  startsOn: day.nullable(),
  status: z.enum(['applied', 'pending', 'rejected']),
  termId: z.guid().nullable(),
  createdAt: iso,
  answeredBy: officeHolderSchema.nullable(),
});

export const chapterSetupGapsSchema = z.strictObject({
  chapterId: z.guid(),
  vacantOffices: z.array(z.string()),
  people: z.array(
    z.strictObject({
      personId: z.guid().nullable(),
      userId: z.guid().nullable(),
      displayName: localized,
      memberType: z.string(),
      hasAccount: z.boolean(),
    }),
  ),
  pending: z.array(setupAnswerSchema),
  canReview: z.boolean(),
  progress: setupProgressSchema,
});
