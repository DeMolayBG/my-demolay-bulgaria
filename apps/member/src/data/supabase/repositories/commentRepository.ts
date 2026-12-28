import { commentCountsSchema, commentPageSchema, commentSchema } from '@db/contracts/comments';

import type { CommentRepository } from '@/data/repositories';

import { callRpc, type SupabaseDeps } from '../rpc';

/**
 * Supabase implementation of `CommentRepository` (M2h.8) over the comment functions of
 * 20260101970120_comments_rpcs.sql. SQL applies the read rule, caps and moderation; the request id
 * goes with each write.
 */
export function createSupabaseCommentRepository(deps: SupabaseDeps): CommentRepository {
  return {
    async list(subjectType, subjectId, before) {
      return callRpc(
        deps,
        'list_comments',
        { p_subject_type: subjectType, p_subject_id: subjectId, p_before: before ?? null },
        { contract: commentPageSchema },
      );
    },
    async counts(subjectType, ids) {
      return callRpc(
        deps,
        'comment_counts',
        { p_subject_type: subjectType, p_ids: ids },
        { contract: commentCountsSchema },
      );
    },
    async add(subjectType, subjectId, body) {
      return callRpc(
        deps,
        'add_comment',
        { p_subject_type: subjectType, p_subject_id: subjectId, p_body: body },
        { contract: commentSchema, audited: true },
      );
    },
    async remove(id) {
      return callRpc(
        deps,
        'delete_comment',
        { p_id: id },
        { contract: commentSchema, audited: true },
      );
    },
    async hide(id, reason) {
      return callRpc(
        deps,
        'hide_comment',
        { p_id: id, p_reason: reason },
        { contract: commentSchema, audited: true },
      );
    },
    async unhide(id) {
      return callRpc(
        deps,
        'unhide_comment',
        { p_id: id },
        { contract: commentSchema, audited: true },
      );
    },
  };
}
