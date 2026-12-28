import type { HideReason } from './chat';
import type { ID, ISODateTime, PersonRef } from './common';

/**
 * Comments on news posts (M2h.2, M2h.8). The shapes repeat the JSON of the comment RPCs
 * (20260101970120_comments_rpcs.sql). Flat, plain text, no replies and no reactions.
 */
export const COMMENT_MAX = 1000;
export const COMMENT_PAGE_SIZE = 30;

/** `parent_post` waits for M2g (public.parent_posts); the server refuses it until then. */
export type CommentSubjectType = 'post' | 'parent_post';

export interface Comment {
  id: ID;
  /** Null when deleted, or hidden and the viewer is neither a moderator nor its author. */
  author: PersonRef | null;
  body: string | null;
  hidden: boolean;
  /** Shown to moderators only. */
  hiddenReason: HideReason | null;
  deleted: boolean;
  createdAt: ISODateTime;
  mine: boolean;
}

export interface CommentPage {
  /** Oldest first within the page. */
  items: Comment[];
  /** More, older comments before the first item. */
  hasMore: boolean;
  canHide: boolean;
  canComment: boolean;
}

/** Visible (not hidden, not deleted) comments per readable post. */
export type CommentCounts = Record<ID, number>;
