import { z } from 'zod';

/**
 * Parents' feed contracts (M2g.8, written against `20260101960220_parents_rpcs.sql`). Every write returns a
 * ParentPost; `rejectReason` is filled only in the author's own list (`list_my_parent_posts`) and in the
 * author's own submit and withdraw results, and is never in a notification.
 */
const iso = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
const localized = z.strictObject({ en: z.string(), bg: z.string() });

export const PARENT_POST_KINDS = ['idea', 'request', 'proposal'] as const;
export const PARENT_POST_STATUSES = ['pending', 'published', 'rejected', 'withdrawn'] as const;

export const parentPostSchema = z.strictObject({
  id: z.uuid(),
  kind: z.enum(PARENT_POST_KINDS),
  title: z.string().min(3).max(120),
  body: z.string().min(10).max(4000),
  status: z.enum(PARENT_POST_STATUSES),
  authorName: localized,
  createdAt: iso,
  publishedAt: iso.nullable(),
  decidedAt: iso.nullable(),
  rejectReason: z.string().nullable(),
});

/** `list_parent_posts`: published, newest first, at most 50; `nextBefore` pages by `published_at`. */
export const parentFeedSchema = z.strictObject({
  items: z.array(parentPostSchema),
  nextBefore: iso.nullable(),
});

/** `list_my_parent_posts`: the author's own posts in every state, newest first, at most 100. */
export const myParentPostsSchema = z.strictObject({
  items: z.array(parentPostSchema),
});

/** `list_pending_parent_posts`: the moderators' queue, oldest first, at most 100; `total` counts all. */
export const pendingParentPostsSchema = z.strictObject({
  items: z.array(parentPostSchema),
  total: z.number().int().nonnegative(),
});
