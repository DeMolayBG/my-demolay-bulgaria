import { z } from 'zod';

import { DB_LIMITS } from '@/domain/limits';
import { OFFICE_CODES, OFFICE_END_REASONS } from '@/domain/types/offices';
import { vmsg } from '@/i18n/validation';

import { isoDateSchema, optionalText, requiredText } from './common';

/**
 * Office forms (M2e.2): record and end. The same checks run in the mock and in SQL
 * (`record_office`, `end_office`): a reason of 5 to 500 characters for the sysadmin's basis and
 * for "Other"; a note of at most 500.
 */

export const OFFICE_REASON_MAX = 500;

export const recordOfficeSchema = z
  .object({
    chapterId: z.string().nullable(),
    officeCode: z.enum(OFFICE_CODES, { error: 'validation.required' }),
    personId: z.string().nullable(),
    userId: z.string().nullable(),
    startsOn: isoDateSchema,
    basis: z.enum(['minutes', 'admin'], { error: 'validation.required' }),
    minutesId: z.string().nullable().optional(),
    reason: optionalText(OFFICE_REASON_MAX).nullable().optional(),
    requestId: z.string().optional(),
  })
  .superRefine((value, ctx) => {
    if (!value.personId && !value.userId) {
      ctx.addIssue({ code: 'custom', path: ['person'], message: 'validation.required' });
    }
    if (value.basis === 'minutes' && !value.minutesId) {
      ctx.addIssue({
        code: 'custom',
        path: ['minutesId'],
        message: 'governanceDb.errors.minutesRequired',
      });
    }
    if (value.basis === 'admin' && (value.reason ?? '').length < DB_LIMITS.MIN_REASON_LENGTH) {
      ctx.addIssue({
        code: 'custom',
        path: ['reason'],
        message: vmsg('validation.tooShort', { count: DB_LIMITS.MIN_REASON_LENGTH }),
      });
    }
  });
export type RecordOfficeForm = z.input<typeof recordOfficeSchema>;

export const endOfficeSchema = z
  .object({
    reason: z.enum(OFFICE_END_REASONS, { error: 'validation.required' }),
    note: optionalText(OFFICE_REASON_MAX).nullable().optional(),
    minutesId: z.string().nullable().optional(),
    requestId: z.string().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.reason === 'other' && (value.note ?? '').length < DB_LIMITS.MIN_REASON_LENGTH) {
      ctx.addIssue({
        code: 'custom',
        path: ['note'],
        message: vmsg('validation.tooShort', { count: DB_LIMITS.MIN_REASON_LENGTH }),
      });
    }
  });

export const correctTermSchema = z.object({
  startsOn: isoDateSchema.optional(),
  closedOn: isoDateSchema.nullable().optional(),
  reason: requiredText(OFFICE_REASON_MAX, DB_LIMITS.MIN_REASON_LENGTH),
});

/**
 * The record form (`RecordOfficeDialog`): the person is one choice (`p:<id>|u:<id>`), the office
 * and chapter come from the row. Mapped to `RecordOfficeInput` on submit.
 */
export const recordOfficeFormSchema = z
  .object({
    person: z.string({ error: 'validation.required' }).min(1, 'validation.required'),
    startsOn: isoDateSchema,
    basis: z.enum(['minutes', 'admin'], { error: 'validation.required' }),
    minutesId: z.string().nullable().optional(),
    reason: optionalText(OFFICE_REASON_MAX).nullable().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.basis === 'minutes' && !value.minutesId) {
      ctx.addIssue({
        code: 'custom',
        path: ['minutesId'],
        message: 'governanceDb.errors.minutesRequired',
      });
    }
    if (value.basis === 'admin' && (value.reason ?? '').length < DB_LIMITS.MIN_REASON_LENGTH) {
      ctx.addIssue({
        code: 'custom',
        path: ['reason'],
        message: vmsg('validation.tooShort', { count: DB_LIMITS.MIN_REASON_LENGTH }),
      });
    }
  });
export type RecordOfficeFormValues = z.input<typeof recordOfficeFormSchema>;
