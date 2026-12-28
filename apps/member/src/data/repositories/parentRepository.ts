import type {
  ID,
  ISODateTime,
  MinorPushControl,
  PushSwitchCategory,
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

  /**
   * `get_parent_post` — one post the caller may read (published for everyone signed in; any own post;
   * pending or rejected for moderators). The author's own post carries the reject reason.
   * @throws NotFoundError when unknown or not readable.
   */
  get(id: ID): Promise<ParentPost>;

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

  /**
   * `parent_minor_push_list` — the caller's linked minor children with the phone-notification
   * switches a parent set for them (M2j decision 7). Empty for anyone who is not a parent.
   */
  minorPushList(): Promise<MinorPushControl[]>;

  /**
   * `parent_minor_push_set` — turns a linked minor's phone notifications off, everything or per
   * category (in-app and e-mail are not touched). Audited with the switches only.
   * @throws ForbiddenError for a caller who is not a parent; NotFoundError for a child who is not
   *   linked or not a minor; ValidationError for a category without a phone switch.
   */
  setMinorPush(
    childId: ID,
    allOff: boolean,
    offCategories: readonly PushSwitchCategory[],
  ): Promise<MinorPushControl>;
}
