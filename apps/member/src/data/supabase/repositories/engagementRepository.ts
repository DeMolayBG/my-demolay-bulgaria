import { announcementViewDbSchema } from '@db/contracts/content';
import {
  importantCapSchema,
  pendingAcksSchema,
  pollOrNullSchema,
  pollSchema,
  postAckExportSchema,
  postAckSchema,
  postAckStatusSchema,
  pushStatusSchema,
  pushSubscribeSchema,
  pushTestSchema,
  pushUnsubscribeSchema,
} from '@db/contracts/engagement';

import { NotFoundError } from '@/data/errors';
import type { EngagementRepository } from '@/data/repositories';

import { isUuid } from '../dto';
import { callRpc, type SupabaseDeps } from '../rpc';
import { createSupabasePostRepository } from './postRepository';

/**
 * Supabase implementation of `EngagementRepository` (M2j) over the band 99 functions. SQL applies
 * the rights, the important cap, the poll rules and the anonymity of anonymous polls.
 */
export function createSupabaseEngagementRepository(deps: SupabaseDeps): EngagementRepository {
  const posts = createSupabasePostRepository(deps);
  const postEntity = (id: string) => ({ type: 'announcement' as const, id });

  return {
    async importantCap(scope, chapterIds) {
      return callRpc(
        deps,
        'important_cap_left',
        { p_scope: scope, p_chapter_ids: chapterIds },
        { contract: importantCapSchema },
      );
    },

    async setPostEngagement(postId, input) {
      if (!isUuid(postId)) throw new NotFoundError('announcement', postId);
      await callRpc(
        deps,
        'post_set_engagement',
        {
          p_post_id: postId,
          p_important: input.important,
          p_ack_required: input.ackRequired,
          p_ack_reminder_days: input.ackRequired ? input.ackReminderDays : null,
        },
        { audited: true, entity: postEntity(postId), contract: announcementViewDbSchema },
      );
      // The post is read again so its photos get signed URLs, as every other post read.
      return posts.get(postId);
    },

    async ack(postId) {
      if (!isUuid(postId)) throw new NotFoundError('announcement', postId);
      return callRpc(
        deps,
        'post_ack',
        { p_post_id: postId },
        { entity: postEntity(postId), contract: postAckSchema },
      );
    },

    async ackStatus(postId) {
      if (!isUuid(postId)) throw new NotFoundError('announcement', postId);
      return callRpc(
        deps,
        'post_ack_status',
        { p_post_id: postId },
        { entity: postEntity(postId), contract: postAckStatusSchema },
      );
    },

    async exportAcks(postId) {
      if (!isUuid(postId)) throw new NotFoundError('announcement', postId);
      return callRpc(
        deps,
        'post_ack_export',
        { p_post_id: postId },
        { audited: true, entity: postEntity(postId), contract: postAckExportSchema },
      );
    },

    async pendingAcks() {
      return callRpc(deps, 'my_pending_acks', {}, { contract: pendingAcksSchema });
    },

    async getPoll(target, targetId) {
      if (!isUuid(targetId))
        throw new NotFoundError(target === 'post' ? 'announcement' : 'event', targetId);
      const poll = await callRpc(
        deps,
        'poll_get',
        { p_target_type: target, p_target_id: targetId },
        { contract: pollOrNullSchema },
      );
      // No poll: PostgREST answers null, which callRpc hands on as undefined.
      return poll ?? null;
    },

    async savePoll(target, targetId, input) {
      if (!isUuid(targetId))
        throw new NotFoundError(target === 'post' ? 'announcement' : 'event', targetId);
      return callRpc(
        deps,
        'poll_save',
        { p_target_type: target, p_target_id: targetId, p_input: input },
        { audited: true, contract: pollSchema },
      );
    },

    async closePoll(pollId) {
      if (!isUuid(pollId)) throw new NotFoundError('poll', pollId);
      return callRpc(
        deps,
        'poll_close',
        { p_poll_id: pollId },
        { audited: true, contract: pollSchema },
      );
    },

    async vote(pollId, optionIds) {
      if (!isUuid(pollId)) throw new NotFoundError('poll', pollId);
      return callRpc(
        deps,
        'poll_vote',
        { p_poll_id: pollId, p_option_ids: optionIds },
        { contract: pollSchema },
      );
    },

    async pushSubscribe(subscription) {
      const result = await callRpc(
        deps,
        'push_subscribe',
        {
          p_endpoint: subscription.endpoint,
          p_p256dh: subscription.p256dh,
          p_auth: subscription.auth,
          p_user_agent: subscription.userAgent.slice(0, 200),
        },
        { contract: pushSubscribeSchema },
      );
      // push_status (refetched after the change) carries what a parent turned off
      return { subscribed: true, devices: result.devices, parentOff: null };
    },

    async pushUnsubscribe(endpoint) {
      const result = await callRpc(
        deps,
        'push_unsubscribe',
        { p_endpoint: endpoint },
        { contract: pushUnsubscribeSchema },
      );
      return { subscribed: false, devices: result.devices, parentOff: null };
    },

    async pushStatus(endpoint) {
      return callRpc(deps, 'push_status', { p_endpoint: endpoint }, { contract: pushStatusSchema });
    },

    async pushTest() {
      return callRpc(deps, 'push_test', {}, { contract: pushTestSchema });
    },
  };
}
