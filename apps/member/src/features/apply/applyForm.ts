import { z } from 'zod';

import { APPLY_LIMITS, type ApplicationSubmitInput } from '@/domain';
import { PARENT_STATUSES } from '@/domain/types/people';

/**
 * The public application form (M2h.10): flat fields for React Hook Form, mapped to the submit input
 * by `toSubmitInput`. The client checks only what a person can fix at once; SQL checks every rule
 * (age, the parent of a minor, the chapter) and its keys land on these fields via `fieldOf`.
 */
const optional = (max: number) => z.string().trim().max(max, 'applyDb.errors.tooLong');
const required = (max: number, key: string) =>
  z.string().trim().min(1, key).max(max, 'applyDb.errors.tooLong');

export const applyFormSchema = z.object({
  chapterId: z.string().min(1, 'applyDb.errors.chapterInvalid'),
  submittedBy: z.enum(['applicant', 'parent']),
  firstNameEn: required(APPLY_LIMITS.NAME_MAX, 'applyDb.errors.nameRequired'),
  middleNameEn: optional(APPLY_LIMITS.NAME_MAX),
  lastNameEn: required(APPLY_LIMITS.NAME_MAX, 'applyDb.errors.nameRequired'),
  firstNameBg: optional(APPLY_LIMITS.NAME_MAX),
  lastNameBg: optional(APPLY_LIMITS.NAME_MAX),
  birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'applyDb.errors.birthDateRequired'),
  email: optional(254),
  phone: optional(40),
  city: optional(120),
  parentName: optional(200),
  parentRelation: optional(60),
  parentEmail: optional(254),
  parentPhone: optional(40),
  parentStatus: z.string(),
  parentConsent: z.boolean(),
  schoolName: optional(200),
  schoolGrade: optional(40),
  interests: optional(APPLY_LIMITS.INTERESTS_MAX),
  howHeard: optional(200),
  beliefAnswer: required(APPLY_LIMITS.BELIEF_MAX, 'applyDb.errors.beliefRequired'),
  sponsor1: required(APPLY_LIMITS.SPONSOR_NAME_MAX, 'applyDb.errors.sponsorRequired'),
  sponsor2: optional(APPLY_LIMITS.SPONSOR_NAME_MAX),
  sponsor3: optional(APPLY_LIMITS.SPONSOR_NAME_MAX),
  sponsorLodge: optional(200),
  relatives: optional(2000),
  privacyAccepted: z.boolean().refine((v) => v, 'applyDb.errors.privacyRequired'),
  website: z.string(),
});
export type ApplyFormValues = z.input<typeof applyFormSchema>;
export type ApplyFormOutput = z.output<typeof applyFormSchema>;

export const emptyApplyForm = (chapterId = ''): ApplyFormValues => ({
  chapterId,
  submittedBy: 'parent',
  firstNameEn: '',
  middleNameEn: '',
  lastNameEn: '',
  firstNameBg: '',
  lastNameBg: '',
  birthDate: '',
  email: '',
  phone: '',
  city: '',
  parentName: '',
  parentRelation: '',
  parentEmail: '',
  parentPhone: '',
  parentStatus: '',
  parentConsent: false,
  schoolName: '',
  schoolGrade: '',
  interests: '',
  howHeard: '',
  beliefAnswer: '',
  sponsor1: '',
  sponsor2: '',
  sponsor3: '',
  sponsorLodge: '',
  relatives: '',
  privacyAccepted: false,
  website: '',
});

const blank = (value: string) => (value.trim() === '' ? undefined : value.trim());

/** The form as `application-submit` takes it. */
export function toSubmitInput(values: ApplyFormOutput): ApplicationSubmitInput {
  const parent = blank(values.parentName);
  const status = PARENT_STATUSES.find((s) => s === values.parentStatus);
  return {
    chapterId: values.chapterId,
    submittedBy: values.submittedBy,
    firstNameEn: values.firstNameEn,
    middleNameEn: blank(values.middleNameEn),
    lastNameEn: values.lastNameEn,
    firstNameBg: blank(values.firstNameBg),
    lastNameBg: blank(values.lastNameBg),
    birthDate: values.birthDate,
    email: blank(values.email),
    phone: blank(values.phone),
    city: blank(values.city),
    schoolName: blank(values.schoolName),
    schoolGrade: blank(values.schoolGrade),
    interests: blank(values.interests),
    howHeard: blank(values.howHeard),
    parents: parent
      ? [
          {
            name: parent,
            relation: blank(values.parentRelation),
            email: blank(values.parentEmail),
            phone: blank(values.parentPhone),
          },
        ]
      : [],
    parentConsent: values.parentConsent,
    privacyAccepted: values.privacyAccepted,
    beliefAnswer: values.beliefAnswer,
    sponsorNames: [values.sponsor1, values.sponsor2, values.sponsor3]
      .map((s) => s.trim())
      .filter(Boolean),
    sponsorLodge: blank(values.sponsorLodge),
    ...(status && { parent1Status: status }),
    masonicRelatives: values.relatives
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(0, APPLY_LIMITS.RELATIVES_MAX)
      .map((name) => ({ name: name.slice(0, 200) })),
  };
}

/** The form field a server error key of `service_application_submit` belongs to. */
export function fieldOf(serverField: string): keyof ApplyFormValues | null {
  switch (serverField) {
    case 'parents':
      return 'parentName';
    case 'sponsorNames':
      return 'sponsor1';
    case 'parentStatus':
      return 'parentStatus';
    case 'masonicRelatives':
      return 'relatives';
    case 'addressLine':
      return 'city';
    default:
      return serverField in emptyApplyForm() ? (serverField as keyof ApplyFormValues) : null;
  }
}
