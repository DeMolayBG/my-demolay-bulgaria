import type {
  AnnouncementView,
  AudienceScope,
  ID,
  ImportantCap,
  PendingAck,
  Poll,
  PollInput,
  PollTarget,
  PostAckExport,
  PostAckStatus,
  PostEngagementInput,
  PushDeviceStatus,
  PushSubscriptionInput,
} from '@/domain';

/**
 * Engagement (M2j): important posts, read confirmations, polls and phone notifications. SQL (band 99)
 * is the source of truth; the mock repeats every rule with the same error keys.
 */
export interface EngagementRepository {
  /** POST rpc/important_cap_left — the weekly cap of important posts of an audience. */
  importantCap(scope: AudienceScope, chapterIds: ID[]): Promise<ImportantCap>;

  /**
   * POST rpc/post_set_engagement — the composer's two switches, after the post is saved. Changing
   * "important" needs post.publish on the audience; audited.
   * @throws ConflictError `engagementDb.errors.importantCap` when a published post is over the cap.
   */
  setPostEngagement(postId: ID, input: PostEngagementInput): Promise<AnnouncementView>;

  /** POST rpc/post_ack — "I have read this"; idempotent. */
  ack(postId: ID): Promise<{ postId: ID; ackedAt: string }>;

  /** POST rpc/post_ack_status — counts for every reader, names for the author and publishers. */
  ackStatus(postId: ID): Promise<PostAckStatus>;

  /** POST rpc/post_ack_export — the lists for a CSV; publishers only; audited. */
  exportAcks(postId: ID): Promise<PostAckExport>;

  /** POST rpc/my_pending_acks — the reader's posts still waiting for a confirmation. */
  pendingAcks(): Promise<PendingAck[]>;

  /** POST rpc/poll_get — the poll of a post or event, or null. */
  getPoll(target: PollTarget, targetId: ID): Promise<Poll | null>;

  /** POST rpc/poll_save — creates or edits the poll; once voted, only a later close. Audited. */
  savePoll(target: PollTarget, targetId: ID, input: PollInput): Promise<Poll>;

  /** POST rpc/poll_close — closes now; audited. */
  closePoll(pollId: ID): Promise<Poll>;

  /** POST rpc/poll_vote — replaces the viewer's choice until the close; [] withdraws it. */
  vote(pollId: ID, optionIds: ID[]): Promise<Poll>;

  /** POST rpc/push_subscribe — registers this device. */
  pushSubscribe(subscription: PushSubscriptionInput): Promise<PushDeviceStatus>;

  /** POST rpc/push_unsubscribe — removes this device. */
  pushUnsubscribe(endpoint: string): Promise<PushDeviceStatus>;

  /** POST rpc/push_status — whether this device is registered. */
  pushStatus(endpoint: string | null): Promise<PushDeviceStatus>;

  /** POST rpc/push_test — a test notification to the viewer's devices. */
  pushTest(): Promise<{ queued: number }>;
}
