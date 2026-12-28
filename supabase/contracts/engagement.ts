import { z } from 'zod';

/**
 * Engagement contracts (M2j, band 99): important posts, read confirmations, polls and phone notifications.
 * Strict zod schemas the shape check parses RPC output with and the Supabase adapter checks results against.
 * Guest counts extend the events contracts (`./events`); the post fields extend `./content`.
 */

const id = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
const isoDateTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
const localized = z.strictObject({ en: z.string(), bg: z.string() });

/** `important_cap_left(scope, chapterIds)`: `left` is null for a caller without post.publish on the audience. */
export const importantCapSchema = z.strictObject({
  cap: z.number().int().min(0),
  left: z.number().int().min(0).nullable(),
});

/** `post_ack(postId)`. */
export const postAckSchema = z.strictObject({ postId: id, ackedAt: isoDateTime });

const ackPerson = z.strictObject({
  userId: id,
  displayName: localized,
  chapterId: id.nullable(),
  chapterName: localized.nullable(),
  ackedAt: isoDateTime.nullable(),
});

/** `post_ack_status(postId)`: counts for every reader; the lists only when `named`. */
export const postAckStatusSchema = z.strictObject({
  postId: id,
  audience: z.number().int().min(0),
  acked: z.number().int().min(0),
  named: z.boolean(),
  ackedList: z.array(ackPerson).nullable(),
  pendingList: z.array(ackPerson).nullable(),
});

/** `post_ack_export(postId)`. */
export const postAckExportSchema = z.strictObject({
  postId: id,
  ackedList: z.array(ackPerson),
  pendingList: z.array(ackPerson),
});

/** `my_pending_acks()`: the home card. */
export const pendingAcksSchema = z.array(
  z.strictObject({
    postId: id,
    title: localized,
    important: z.boolean(),
    publishedAt: isoDateTime,
  }),
);

/** The poll as the caller may see it (`poll_get`, `poll_save`, `poll_vote`, `poll_close`, `poll_results`). */
export const pollSchema = z.strictObject({
  id,
  postId: id.nullable(),
  eventId: id.nullable(),
  question: localized,
  kind: z.enum(['single', 'multiple']),
  maxChoices: z.number().int().min(2).max(10).nullable(),
  results: z.enum(['named', 'anonymous']),
  closesAt: isoDateTime,
  closedEarlyAt: isoDateTime.nullable(),
  closed: z.boolean(),
  createdBy: id,
  canManage: z.boolean(),
  canVote: z.boolean(),
  canSeeNames: z.boolean(),
  hasVotes: z.boolean(),
  myChoices: z.array(id),
  /** null until the caller may see the counts (after voting, as a manager, or after the close). */
  voterCount: z.number().int().min(0).nullable(),
  options: z.array(
    z.strictObject({
      id,
      position: z.number().int().min(0).max(9),
      label: localized,
      count: z.number().int().min(0).nullable(),
      /** Only for a named poll and only for those who may see names; never for an anonymous poll. */
      voters: z.array(z.strictObject({ userId: id, displayName: localized })).nullable(),
    }),
  ),
});
/** `poll_get`: null without a poll, which the adapter receives as undefined (callRpc maps null data). */
export const pollOrNullSchema = pollSchema.nullish();

/** `push_subscribe`, `push_unsubscribe`, `push_status`, `push_test`. */
export const pushSubscribeSchema = z.strictObject({ id, devices: z.number().int().min(0) });
export const pushUnsubscribeSchema = z.strictObject({
  removed: z.boolean(),
  devices: z.number().int().min(0),
});
/** The categories with a phone switch (chat has none). */
export const PUSH_SWITCH_CATEGORIES = [
  'announcements',
  'events',
  'resources',
  'chapter',
  'approvals',
  'account',
  'system',
] as const;
const pushCategory = z.enum(PUSH_SWITCH_CATEGORIES);

/** What a linked parent turned off for a minor (20260101990500); null when nothing is off or the member is adult. */
export const minorPushOffSchema = z.strictObject({
  allOff: z.boolean(),
  categories: z.array(pushCategory),
});
export const pushStatusSchema = z.strictObject({
  subscribed: z.boolean(),
  devices: z.number().int().min(0),
  parentOff: minorPushOffSchema.nullable(),
});

/** `parent_minor_push_list()` (one row per linked minor) and `parent_minor_push_set(...)` (the changed row). */
export const minorPushControlSchema = z.strictObject({
  childId: id,
  displayName: localized,
  allOff: z.boolean(),
  offCategories: z.array(pushCategory),
  updatedAt: isoDateTime.nullable(),
});
export const minorPushControlListSchema = z.array(minorPushControlSchema);
export const pushTestSchema = z.strictObject({ queued: z.number().int().min(0) });

/** One row of `push_claim` (service role, push-send). */
export const pushClaimRowSchema = z.strictObject({
  id,
  endpoint: z.string().url(),
  p256dh: z.string(),
  auth: z.string(),
  title_key: z.string().regex(/^push\.titles\.[a-zA-Z]+$/),
  link: z.string().nullable(),
  language: z.enum(['bg', 'en']),
  attempts: z.number().int().min(1),
});

export type PushClaimRow = z.infer<typeof pushClaimRowSchema>;
