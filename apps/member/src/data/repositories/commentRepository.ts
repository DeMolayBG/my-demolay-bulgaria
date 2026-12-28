import type {
  Comment,
  CommentCounts,
  CommentPage,
  CommentSubjectType,
  HideReason,
  ID,
} from '@/domain';

/**
 * Comments on news posts (M2h.8). SQL is the source of truth (20260101970120); the mock repeats every
 * rule with the same error keys. The read rule is the post's own; only a published post takes comments.
 */
export interface CommentRepository {
  /** POST rpc/list_comments — the newest page before `before`, oldest first, and the caller's rights. */
  list(subjectType: CommentSubjectType, subjectId: ID, before?: string): Promise<CommentPage>;
  /** POST rpc/comment_counts — at most 50 ids; unreadable posts are left out. */
  counts(subjectType: CommentSubjectType, ids: ID[]): Promise<CommentCounts>;
  /**
   * POST rpc/add_comment.
   * @throws ValidationError `commentsDb.errors.invalidBody`; ConflictError `commentsDb.errors.rateLimited`.
   */
  add(subjectType: CommentSubjectType, subjectId: ID, body: string): Promise<Comment>;
  /** POST rpc/delete_comment — the author only; leaves a tombstone. */
  remove(id: ID): Promise<Comment>;
  /** POST rpc/hide_comment — the post's approvers and system administrators; audited. */
  hide(id: ID, reason: HideReason): Promise<Comment>;
  /** POST rpc/unhide_comment — audited. */
  unhide(id: ID): Promise<Comment>;
}
