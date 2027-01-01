import { z } from 'zod';

/**
 * What the public website reads with the publishable key (M5): the views `public_chapters`,
 * `public_posts` and `public_events`. A column added to a view is refused here on purpose: anything
 * new on the public site is a decision.
 */
const uuid = z.guid();
const timestamp = z.iso.datetime({ offset: true });

export const publicChapterRowSchema = z.strictObject({
  id: uuid,
  slug: z.string().min(1),
  name_en: z.string(),
  name_bg: z.string(),
  city_en: z.string(),
  city_bg: z.string(),
  description_en: z.string(),
  description_bg: z.string(),
  founded_at: z.string().nullable(),
  /** Never shown: the site uses no picture from the member area. */
  image_path: z.string().nullable(),
});
export type PublicChapterRow = z.infer<typeof publicChapterRowSchema>;

export const publicPostRowSchema = z.strictObject({
  id: uuid,
  public_slug: z.string().min(1),
  audience_scope: z.enum(['national', 'europe', 'chapter', 'multi_chapter']),
  chapter_id: uuid.nullable(),
  title_en: z.string(),
  title_bg: z.string(),
  summary_en: z.string(),
  summary_bg: z.string(),
  /** Plain text, never HTML. */
  body_en: z.string(),
  body_bg: z.string(),
  published_at: timestamp,
  signed_off_at: timestamp.nullable(),
  updated_at: timestamp,
});
export type PublicPostRow = z.infer<typeof publicPostRowSchema>;

/** `public_events` (M5.9): no venue, address, link, description, organiser or creator. */
export const publicEventRowSchema = z.strictObject({
  id: uuid,
  title_en: z.string(),
  title_bg: z.string(),
  starts_at: timestamp,
  ends_at: timestamp,
  date_precision: z.enum(['exact', 'month']),
  city_en: z.string(),
  city_bg: z.string(),
  chapter_id: uuid.nullable(),
  scope: z.enum(['national', 'chapter']),
  obligatory_day: z.string().nullable(),
  cancelled: z.boolean(),
});
export type PublicEventRow = z.infer<typeof publicEventRowSchema>;
