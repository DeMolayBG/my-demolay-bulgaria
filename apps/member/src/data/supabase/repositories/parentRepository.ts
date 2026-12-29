import { minorPushControlListSchema, minorPushControlSchema } from '@db/contracts/engagement';
import {
  myParentPostsSchema,
  parentFeedSchema,
  parentPostSchema,
  pendingParentPostsSchema,
} from '@db/contracts/parents';

import { NotFoundError } from '@/data/errors';
import type { ParentRepository } from '@/data/repositories';

import { isUuid } from '../dto';
import { callRpc, type SupabaseDeps } from '../rpc';

/**
 * Supabase implementation of `ParentRepository` (M2g.9) over the RPCs of
 * `20260101960220_parents_rpcs.sql` (and `get_parent_post`, 20260101985010). The database decides who reads, posts and moderates.
 */
export function createSupabaseParentRepository(deps: SupabaseDeps): ParentRepository {
  async function decide(name: string, id: string, extra: Record<string, unknown> = {}) {
    if (!isUuid(id)) throw new NotFoundError('parent_post', id);
    return await callRpc(
      deps,
      name,
      { p_id: id, ...extra },
      { audited: true, entity: { type: 'parent_post', id }, contract: parentPostSchema },
    );
  }

  return {
    async listPosts(before, limit) {
      const args: Record<string, unknown> = {};
      if (before) args.p_before = before;
      if (limit !== undefined) args.p_limit = limit;
      return await callRpc(deps, 'list_parent_posts', args, { contract: parentFeedSchema });
    },

    async get(id) {
      if (!isUuid(id)) throw new NotFoundError('parent_post', id);
      return await callRpc(deps, 'get_parent_post', { p_id: id }, { contract: parentPostSchema });
    },

    async listMine() {
      const page = await callRpc(
        deps,
        'list_my_parent_posts',
        {},
        { contract: myParentPostsSchema },
      );
      return page.items;
    },

    async listPending() {
      return await callRpc(
        deps,
        'list_pending_parent_posts',
        {},
        {
          contract: pendingParentPostsSchema,
        },
      );
    },

    async submit(input) {
      return await callRpc(
        deps,
        'submit_parent_post',
        { p_input: { kind: input.kind, title: input.title, body: input.body } },
        { audited: true, contract: parentPostSchema },
      );
    },

    withdraw: (id) => decide('withdraw_parent_post', id),
    approve: (id) => decide('approve_parent_post', id),
    reject: (id, reason) => decide('reject_parent_post', id, { p_reason: reason }),

    async minorPushList() {
      return await callRpc(
        deps,
        'parent_minor_push_list',
        {},
        { contract: minorPushControlListSchema },
      );
    },

    async setMinorPush(childId, allOff, offCategories) {
      if (!isUuid(childId)) throw new NotFoundError('member', childId);
      return await callRpc(
        deps,
        'parent_minor_push_set',
        { p_child_id: childId, p_all_off: allOff, p_off_categories: [...offCategories] },
        {
          audited: true,
          entity: { type: 'member', id: childId },
          contract: minorPushControlSchema,
        },
      );
    },
  };
}
