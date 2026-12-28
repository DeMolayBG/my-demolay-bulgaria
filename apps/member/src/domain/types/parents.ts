import type { ID, ISODateTime, LocalizedText } from './common';

/**
 * The parents' feed (M2g.8 and M2g.9). Parents post an idea, a request or a proposal; a national
 * moderator approves each post before everyone signed in reads it. Plain text only. Matches
 * `supabase/contracts/parents.ts`.
 */
export const PARENT_POST_KINDS = ['idea', 'request', 'proposal'] as const;
export type ParentPostKind = (typeof PARENT_POST_KINDS)[number];

export const PARENT_POST_STATUSES = ['pending', 'published', 'rejected', 'withdrawn'] as const;
export type ParentPostStatus = (typeof PARENT_POST_STATUSES)[number];

/** The form limits, as the table's checks. */
export const PARENT_POST_LIMITS = {
  titleMin: 3,
  titleMax: 120,
  bodyMin: 10,
  bodyMax: 4000,
  reasonMin: 5,
  reasonMax: 300,
  maxPending: 5,
  pageMax: 50,
} as const;

export interface ParentPost {
  id: ID;
  kind: ParentPostKind;
  title: string;
  body: string;
  status: ParentPostStatus;
  /** The author's display name only; no child's name is ever stored. */
  authorName: LocalizedText;
  createdAt: ISODateTime;
  publishedAt: ISODateTime | null;
  decidedAt: ISODateTime | null;
  /** Only in the author's own list. */
  rejectReason: string | null;
}

export interface ParentPostInput {
  kind: ParentPostKind;
  title: string;
  body: string;
}

export interface ParentFeedPage {
  items: ParentPost[];
  /** Pass as `before` for the next page; null on the last page. */
  nextBefore: ISODateTime | null;
}

export interface PendingParentPosts {
  items: ParentPost[];
  total: number;
}
