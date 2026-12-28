import type {
  ID,
  ISODateTime,
  ParentFeedPage,
  ParentPost,
  ParentPostInput,
  PendingParentPosts,
} from '@/domain';

/**
 * The parents' feed (M2g.8, M2g.9). Every signed-in, active member type reads the published feed;
 * only parents post; only holders of `parents.moderate` decide, never on their own post.
 */
export interface ParentRepository {
  /** `list_parent_posts` — published, newest first; `limit` at most 50; pages by `before`. */
  listPosts(before?: ISODateTime | null, limit?: number): Promise<ParentFeedPage>;

  /** `list_my_parent_posts` — the author's own posts in every state, with the reject reason. */
  listMine(): Promise<ParentPost[]>;

  /**
   * `list_pending_parent_posts` — the moderation queue, oldest first.
   * @throws ForbiddenError without `parents.moderate`.
   */
  listPending(): Promise<PendingParentPosts>;

  /**
   * `submit_parent_post` — a parent's post, pending until a moderator approves it.
   * @throws ValidationError `parentsDb.errors.invalidInput`; ConflictError `parentsDb.errors.tooManyPending`.
   */
  submit(input: ParentPostInput): Promise<ParentPost>;

  /** `withdraw_parent_post` — the author, while pending or published. */
  withdraw(id: ID): Promise<ParentPost>;

  /** `approve_parent_post` — a moderator, not the author, while pending. */
  approve(id: ID): Promise<ParentPost>;

  /**
   * `reject_parent_post` — a moderator, not the author, while pending; the reason (5 to 300
   * characters) is shown only to the author and never copied into the notification.
   */
  reject(id: ID, reason: string): Promise<ParentPost>;
}
