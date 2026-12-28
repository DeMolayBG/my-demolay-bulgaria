import { z } from 'zod';

import { personRefSchema } from './foundation';

/**
 * Comment contracts (M2h.2, written against `20260101970120_comments_rpcs.sql`). The app types are in
 * apps/member/src/domain/types/comments.ts. A hidden comment carries no author and no body for ordinary
 * readers; a deleted one carries neither for anyone.
 */
const id = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
const isoDateTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);

export const commentSchema = z.strictObject({
  id,
  author: personRefSchema.nullable(),
  body: z.string().max(1000).nullable(),
  hidden: z.boolean(),
  hiddenReason: z.enum(['abuse', 'harassment', 'spam', 'personal_data', 'other']).nullable(),
  deleted: z.boolean(),
  createdAt: isoDateTime,
  mine: z.boolean(),
});

export const commentPageSchema = z.strictObject({
  items: z.array(commentSchema).max(50),
  hasMore: z.boolean(),
  canHide: z.boolean(),
  canComment: z.boolean(),
});

export const commentCountsSchema = z.record(id, z.number().int().min(0));
