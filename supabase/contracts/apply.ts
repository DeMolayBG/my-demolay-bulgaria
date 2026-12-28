import { z } from 'zod';

/**
 * Membership application contracts (M2h.4, written against `20260101970330_apply_submit.sql`,
 * `20260101970340_apply_review_rpcs.sql` and `20260101970350_apply_ballot_initiate.sql`). The app
 * types are in apps/member/src/domain/types/applications.ts. The belief text and the relatives'
 * names are only in `applicationRestrictedSchema` (person.restricted.read).
 */
const id = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const isoDateTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
const localized = z.strictObject({ en: z.string(), bg: z.string() });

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
export const PARENT_STATUSES = ['mason', 'senior_demolay', 'both', 'neither', 'unknown'] as const;

export const applicationSummarySchema = z.strictObject({
  id,
  reference: z.string().regex(/^[A-HJ-NP-Z2-9]{8}$/),
  chapterId: id,
  chapterName: localized,
  status: z.enum(APPLICATION_STATUSES),
  submittedBy: z.enum(['applicant', 'parent']),
  firstNameEn: z.string().nullable(),
  lastNameEn: z.string().nullable(),
  firstNameBg: z.string().nullable(),
  lastNameBg: z.string().nullable(),
  age: z.number().int().nullable(),
  submittedAt: isoDateTime,
  firstReadingOn: isoDate.nullable(),
  secondReadingOn: isoDate.nullable(),
  interviewOn: isoDate.nullable(),
  ballotResult: z.enum(['elected', 'deferred', 'rejected']).nullable(),
  initiatedOn: isoDate.nullable(),
  scrubbed: z.boolean(),
});
export const applicationListSchema = z.array(applicationSummarySchema).max(100);

export const applicationParentSchema = z.strictObject({
  name: z.string(),
  relation: z.string().nullable(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
});

export const applicationDetailSchema = applicationSummarySchema.extend({
  middleNameEn: z.string().nullable(),
  birthDate: isoDate.nullable(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  addressLine: z.string().nullable(),
  city: z.string().nullable(),
  postalCode: z.string().nullable(),
  schoolName: z.string().nullable(),
  schoolGrade: z.string().nullable(),
  interests: z.string().nullable(),
  howHeard: z.string().nullable(),
  parents: z.array(applicationParentSchema).max(2),
  parentConsent: z.boolean(),
  ballotMinutes: z
    .strictObject({ id, number: z.number().int(), year: z.number().int(), meetingDate: isoDate })
    .nullable(),
  decidedAt: isoDateTime.nullable(),
  personId: id.nullable(),
  updatedAt: isoDateTime,
  canAct: z.boolean(),
  canReadRestricted: z.boolean(),
  restricted: z
    .strictObject({
      beliefGiven: z.boolean(),
      sponsorNames: z.array(z.string()).max(3),
      sponsorLodge: z.string().nullable(),
      sponsorLodgeTown: z.string().nullable(),
      parentStatuses: z.tuple([
        z.enum(PARENT_STATUSES).nullable(),
        z.enum(PARENT_STATUSES).nullable(),
      ]),
      relativesCount: z.number().int().min(0),
    })
    .nullable(),
});

export const applicationRestrictedSchema = z.strictObject({
  beliefAnswer: z.string(),
  sponsorNames: z.array(z.string()).max(3),
  sponsorLodge: z.string().nullable(),
  sponsorLodgeTown: z.string().nullable(),
  parent1Status: z.enum(PARENT_STATUSES).nullable(),
  parent2Status: z.enum(PARENT_STATUSES).nullable(),
  masonicRelatives: z
    .array(
      z.strictObject({
        name: z.string(),
        relationship: z.string().optional(),
        lodge: z.string().optional(),
      }),
    )
    .max(20),
});

export const applicationInitiateSchema = z.strictObject({
  application: applicationDetailSchema,
  personId: id,
});

export const applicationReferenceSchema = z.strictObject({
  reference: z.string().regex(/^[A-HJ-NP-Z2-9]{8}$/),
});
