/**
 * The public sign-off of an event (M5.9, written against `20260101997020_events_public_rpcs.sql`).
 * What the website reads is `publicEventRowSchema` in ./publicSite.ts.
 *
 * RPCs: `event_public_get(p_event_id)` (anyone who can read the event) and
 * `event_public_set(p_event_id, p_on, p_city, p_request_id)` (`event.approve`; turning on also
 * needs an adult) both return `eventPublicStateSchema`. `p_city` is `{en, bg}` and is read only when
 * turning on; a missing or long city is PT422 on `city.en` or `city.bg`.
 */
import { z } from 'zod';

import { personRefSchema } from './foundation';

const id = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
const isoDateTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
const localized = z.strictObject({ en: z.string(), bg: z.string() });

/** Why the caller cannot turn the event on now. The city is not one: it comes with the call. */
export const EVENT_PUBLIC_BLOCKERS = [
  'adultOnly',
  'notPublished',
  'notPublicCeremony',
  'titleMissing',
] as const;
export type EventPublicBlocker = (typeof EVENT_PUBLIC_BLOCKERS)[number];

export const eventPublicStateSchema = z.strictObject({
  eventId: id,
  isPublic: z.boolean(),
  approvedAt: isoDateTime.nullable(),
  /** Null when not public, and for a caller who cannot change it. */
  approvedBy: personRefSchema.nullable(),
  /** The city stored for the website; empty strings until it was first put there. */
  city: localized,
  /** To fill the form in; empty strings for a national event. */
  chapterCity: localized,
  /** The caller holds `event.approve` for this event. */
  canChange: z.boolean(),
  /** Empty for a caller who cannot change it. */
  blockers: z.array(z.enum(EVENT_PUBLIC_BLOCKERS)),
  /** It was on the site and a later edit took it off; false for a caller who cannot change it. */
  removedByEdit: z.boolean(),
});
export type EventPublicState = z.infer<typeof eventPublicStateSchema>;
