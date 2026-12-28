import { z } from 'zod';

import { COMMENT_MAX, HIDE_REASONS, type Comment, type CommentPage } from '@/domain';

/** Comments (M2h.8): the body rule of add_comment, the hide form and the page merge. */
// eslint-disable-next-line no-control-regex -- the SQL rejects the same control characters
const CONTROL = /[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

/** As add_comment: 1 to 1000 characters after trimming, plain text without control characters. */
export function validComment(body: string): boolean {
  const text = body.trim();
  return text.length >= 1 && text.length <= COMMENT_MAX && !CONTROL.test(text);
}

/**
 * Pages arrive newest first (the first page holds the latest comments); each page is oldest first.
 * The thread reads oldest first, so the older pages go before.
 */
export function mergeCommentPages(pages: readonly CommentPage[] | undefined): Comment[] {
  if (!pages) return [];
  const seen = new Set<string>();
  const result: Comment[] = [];
  for (const page of [...pages].reverse()) {
    for (const item of page.items) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      result.push(item);
    }
  }
  return result;
}

/** The errors that mean "no comment section here": the post is not readable or not published. */
export const SECTION_HIDDEN_KEYS = new Set([
  'commentsDb.errors.notReadable',
  'commentsDb.errors.postNotPublished',
]);

export const hideCommentSchema = z.object({
  reason: z.enum(HIDE_REASONS, { error: 'validation.selectOption' }),
});
export type HideCommentValues = z.input<typeof hideCommentSchema>;
