import type { CommentRow } from '@/data/store/schema';

import { ago, type SeedContext } from './context';

/**
 * Fictional comments (M2h.8) on two seeded posts: the Sofia hike and the national conference. One is
 * hidden by the Chairman of Sofia, so the moderator and author views have something to show. Two
 * more sit under the published parents' post `pp-1`.
 */
export function seedComments(ctx: SeedContext): CommentRow[] {
  return [
    {
      id: 'cmt-hike-1',
      postId: 'ann-ch1-vitosha-hike',
      parentPostId: null,
      authorId: 'u-member',
      body: 'I am in. Do we meet at the bus stop?',
      createdAt: ago(ctx, { hours: 20 }),
      deletedAt: null,
      hiddenAt: null,
      hiddenBy: null,
      hiddenReason: null,
    },
    {
      id: 'cmt-hike-2',
      postId: 'ann-ch1-vitosha-hike',
      parentPostId: null,
      authorId: 'u-officer',
      body: 'Yes, 8:30 at the last stop of bus 66.\nBring water and a warm layer.',
      createdAt: ago(ctx, { hours: 19 }),
      deletedAt: null,
      hiddenAt: null,
      hiddenBy: null,
      hiddenReason: null,
    },
    {
      id: 'cmt-hike-3',
      postId: 'ann-ch1-vitosha-hike',
      parentPostId: null,
      authorId: 'u-s03',
      body: 'Off-topic remark (example).',
      createdAt: ago(ctx, { hours: 18 }),
      deletedAt: null,
      hiddenAt: ago(ctx, { hours: 17 }),
      hiddenBy: 'u-advisor',
      hiddenReason: 'spam',
    },
    {
      id: 'cmt-conf-1',
      postId: 'ann-nat-conference',
      parentPostId: null,
      authorId: 'u-advisor',
      body: 'Sofia chapter will send four delegates.',
      createdAt: ago(ctx, { days: 2 }),
      deletedAt: null,
      hiddenAt: null,
      hiddenBy: null,
      hiddenReason: null,
    },
    {
      id: 'cmt-pp1-1',
      postId: null,
      parentPostId: 'pp-1',
      authorId: 'u-par1',
      body: 'Count me in for Tuesdays and Thursdays.',
      createdAt: ago(ctx, { days: 30 }),
      deletedAt: null,
      hiddenAt: null,
      hiddenBy: null,
      hiddenReason: null,
    },
    {
      id: 'cmt-pp1-2',
      postId: null,
      parentPostId: 'pp-1',
      authorId: 'u-officer',
      body: 'Good idea. The chapter can share the meeting times early.',
      createdAt: ago(ctx, { days: 29 }),
      deletedAt: null,
      hiddenAt: null,
      hiddenBy: null,
      hiddenReason: null,
    },
  ];
}
