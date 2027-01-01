/**
 * The enquiry form's rules in the browser: the shape and sizes of `enquiryInputSchema`
 * (supabase/contracts/functions.ts), and the rules between fields that `service_enquiry_submit`
 * checks again, which is what counts.
 */
import {
  ENQUIRERS,
  ENQUIRY_AGE_BANDS,
  enquiryInputSchema,
  type EnquiryInput,
} from '@db/contracts/functions';

export { ENQUIRERS, ENQUIRY_AGE_BANDS };
export type Enquirer = (typeof ENQUIRERS)[number];
export type AgeBand = (typeof ENQUIRY_AGE_BANDS)[number];

const shape = enquiryInputSchema.shape;
export const MAX_LENGTH = {
  parentEmail: shape.parentEmail.unwrap().maxLength ?? undefined,
  parentPhone: shape.parentPhone.unwrap().maxLength ?? undefined,
  firstName: shape.firstName.maxLength ?? undefined,
  lastName: shape.lastName.unwrap().maxLength ?? undefined,
  email: shape.email.unwrap().maxLength ?? undefined,
  phone: shape.phone.unwrap().maxLength ?? undefined,
  message: shape.message.unwrap().maxLength ?? undefined,
};

/** The same patterns as the database. */
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const PHONE = /^\+?[0-9 ()-]{6,40}$/;

export interface EnquiryValues {
  enquirer: Enquirer | '';
  ageBand: AgeBand | '';
  parentEmail: string;
  parentPhone: string;
  /** Empty: "I'm not sure". */
  chapterId: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  message: string;
  privacyAccepted: boolean;
}

export function emptyValues(chapterId = ''): EnquiryValues {
  return {
    enquirer: '',
    ageBand: '',
    parentEmail: '',
    parentPhone: '',
    chapterId,
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    message: '',
    privacyAccepted: false,
  };
}

/** The fields in the order of the form, which the error summary follows. */
export const FIELDS = [
  'enquirer',
  'ageBand',
  'chapterId',
  'firstName',
  'lastName',
  'email',
  'phone',
  'parentEmail',
  'parentPhone',
  'message',
  'privacyAccepted',
] as const satisfies readonly (keyof EnquiryValues)[];
export type Field = (typeof FIELDS)[number];

export type ErrorCode =
  | 'enquirerRequired'
  | 'ageBandRequired'
  | 'chapterInvalid'
  | 'nameRequired'
  | 'contactRequired'
  | 'emailInvalid'
  | 'phoneInvalid'
  | 'parentRequired'
  | 'privacyRequired'
  | 'check';
export type Errors = Partial<Record<Field, ErrorCode>>;

export const isUnder14 = (values: EnquiryValues) =>
  values.enquirer === 'young_man' && values.ageBand === '12_13';

export function validate(values: EnquiryValues): Errors {
  const errors: Errors = {};
  const [email, phone, parentEmail, parentPhone] = [
    values.email,
    values.phone,
    values.parentEmail,
    values.parentPhone,
  ].map((value) => value.trim()) as [string, string, string, string];

  if (!values.enquirer) errors.enquirer = 'enquirerRequired';
  if (values.enquirer === 'young_man' && !values.ageBand) errors.ageBand = 'ageBandRequired';
  if (!values.firstName.trim()) errors.firstName = 'nameRequired';
  if (!email && !phone) errors.email = 'contactRequired';
  if (email && !EMAIL.test(email)) errors.email = 'emailInvalid';
  if (phone && !PHONE.test(phone)) errors.phone = 'phoneInvalid';
  if (isUnder14(values)) {
    if (!parentEmail && !parentPhone) errors.parentEmail = 'parentRequired';
    if (parentEmail && !EMAIL.test(parentEmail)) errors.parentEmail = 'emailInvalid';
    if (parentPhone && !PHONE.test(parentPhone)) errors.parentPhone = 'phoneInvalid';
  }
  if (!values.privacyAccepted) errors.privacyAccepted = 'privacyRequired';
  return errors;
}

/** What is sent: trimmed, empty fields left out, an age and a parent only where they belong. */
export function toInput(values: EnquiryValues, locale: 'bg' | 'en'): EnquiryInput {
  const optional = <K extends string>(key: K, value: string) =>
    (value.trim() ? { [key]: value.trim() } : {}) as Partial<Record<K, string>>;
  const under14 = isUnder14(values);
  return enquiryInputSchema.parse({
    enquirer: values.enquirer,
    ...(values.enquirer === 'young_man' && { ageBand: values.ageBand }),
    ...(under14 && optional('parentEmail', values.parentEmail)),
    ...(under14 && optional('parentPhone', values.parentPhone)),
    ...optional('chapterId', values.chapterId),
    firstName: values.firstName.trim(),
    ...optional('lastName', values.lastName),
    ...optional('email', values.email),
    ...optional('phone', values.phone),
    ...optional('message', values.message),
    locale,
    privacyAccepted: values.privacyAccepted,
  });
}
