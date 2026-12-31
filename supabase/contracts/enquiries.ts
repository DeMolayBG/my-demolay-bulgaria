/**
 * Website enquiry contracts (M5.1, written against `20260101996020_enquiries_submit.sql`,
 * `20260101996030_enquiries_rpcs.sql` and `20260101996040_enquiries_daily.sql`). What the public
 * form sends is `enquiryInputSchema` in ./functions.ts.
 *
 * RPCs (enquiry.manage): `enquiry_list(p_status, p_chapter, p_limit, p_before)` returns
 * `enquiryListSchema`; `enquiry_get(p_id)` and `enquiry_set_status(p_id, p_status, p_request_id)`
 * return `enquiryDetailSchema`; `enquiry_delete(p_id, p_request_id)` returns
 * `enquiryDeletedSchema`. Service role: `service_enquiry_submit(p_input, p_client_hash)` returns
 * `{received: true}` and `service_enquiries_daily()` returns `enquiriesDailySchema`.
 */
import { z } from 'zod';

import { ENQUIRERS, ENQUIRY_AGE_BANDS, MESSAGE_LANGUAGES } from './functions';

const id = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
const isoDateTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
const localized = z.strictObject({ en: z.string(), bg: z.string() });

export const ENQUIRY_STATUSES = ['new', 'answered', 'closed'] as const;
export type EnquiryStatus = (typeof ENQUIRY_STATUSES)[number];

/** A row of the inbox: no message and no contact details. */
export const enquirySummarySchema = z.strictObject({
  id,
  enquirer: z.enum(ENQUIRERS),
  ageBand: z.enum(ENQUIRY_AGE_BANDS).nullable(),
  /** Null: "I'm not sure"; only national holders see it. */
  chapterId: id.nullable(),
  chapterName: localized.nullable(),
  firstName: z.string(),
  lastName: z.string().nullable(),
  locale: z.enum(MESSAGE_LANGUAGES),
  status: z.enum(ENQUIRY_STATUSES),
  createdAt: isoDateTime,
  answeredAt: isoDateTime.nullable(),
});
export type EnquirySummary = z.infer<typeof enquirySummarySchema>;

/** `newCount`: the new enquiries the caller may see (of the chosen chapter, if one is chosen). */
export const enquiryListSchema = z.strictObject({
  items: z.array(enquirySummarySchema).max(100),
  newCount: z.number().int().nonnegative(),
});
export type EnquiryList = z.infer<typeof enquiryListSchema>;

export const enquiryDetailSchema = enquirySummarySchema.extend({
  email: z.string().nullable(),
  phone: z.string().nullable(),
  /** Set for a `12_13` enquiry only; the parent is contacted first. */
  parentEmail: z.string().nullable(),
  parentPhone: z.string().nullable(),
  message: z.string().nullable(),
  answeredBy: z
    .strictObject({ id, displayName: localized, avatarUrl: z.string().nullable() })
    .nullable(),
});
export type EnquiryDetail = z.infer<typeof enquiryDetailSchema>;

export const enquiryDeletedSchema = z.strictObject({ id, deleted: z.literal(true) });

/** Counts only. */
export const enquiriesDailySchema = z.strictObject({
  purged: z.number().int().nonnegative(),
  reminded: z.number().int().nonnegative(),
});
