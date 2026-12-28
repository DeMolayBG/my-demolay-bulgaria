import { z } from 'zod';

/**
 * Help center contracts (M2h.3, written against `20260101970205_settings_support_email.sql` and
 * `20260101970230_faq_rpcs.sql`). The app types are in apps/member/src/domain/types/faq.ts.
 */
const id = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
const isoDateTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
const localized = z.strictObject({ en: z.string(), bg: z.string() });

export const faqItemSchema = z.strictObject({
  id,
  position: z.number().int().min(1),
  question: localized,
  answer: localized,
  published: z.boolean(),
  updatedAt: isoDateTime,
});
export const faqListSchema = z.array(faqItemSchema).max(60);

export const supportEmailSchema = z.string().max(254);

export const settingResultSchema = z.strictObject({
  key: z.string(),
  value: z.string(),
});

/**
 * The welcome page texts a system administrator stored (`20260101980500_welcome_texts.sql`); '' means
 * "use the default text of the app".
 */
const welcomeSections = z.strictObject({
  whatsNew: z.string().max(2000),
  rules: z.string().max(2000),
  advice: z.string().max(2000),
  requests: z.string().max(2000),
});
const welcomeLanguages = z.strictObject({ en: welcomeSections, bg: welcomeSections });
export const welcomeTextsSchema = z.strictObject({
  member: welcomeLanguages,
  parent: welcomeLanguages,
});
