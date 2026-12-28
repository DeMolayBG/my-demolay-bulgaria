import type { ParentPostRow } from '../../store/schema';
import { daysFrom, type SeedContext } from './context';

/**
 * Fictional parents' posts (M2g.9): six published, two pending and one rejected, by the fictional
 * parent personas. No child's name, health or family detail appears in any of them.
 */
type Seed = [
  id: string,
  authorId: string,
  kind: ParentPostRow['kind'],
  status: ParentPostRow['status'],
  createdDays: number,
  title: string,
  body: string,
  rejectReason?: string,
];

const POSTS: Seed[] = [
  [
    'pp-1',
    'u-parent',
    'idea',
    'published',
    -40,
    'Car pooling to chapter meetings',
    'Several of us drive from the same neighbourhoods. A shared list of drivers for the Thursday meetings would save time and fuel.\nAnyone interested can reply to the chapter secretary.',
  ],
  [
    'pp-2',
    'u-par1',
    'proposal',
    'published',
    -32,
    'A parents’ evening once a term',
    'I propose a short evening for parents each term, with the Chapter Advisor explaining the plans for the next months and answering questions.',
  ],
  [
    'pp-3',
    'u-par2',
    'request',
    'published',
    -25,
    'Packing list for the summer camp',
    'Could the organisers publish the packing list for the summer camp a month in advance? It makes shopping easier for families.',
  ],
  [
    'pp-4',
    'u-parent',
    'proposal',
    'published',
    -18,
    'Help with the charity bazaar',
    'Parents can bake and run a stall at the spring charity bazaar. I suggest we collect names a few weeks before the date.',
  ],
  [
    'pp-5',
    'u-par3',
    'idea',
    'published',
    -11,
    'Photos from events in one place',
    'An album that only members and parents can open would keep event photos in one place instead of many chat groups.',
  ],
  [
    'pp-6',
    'u-par1',
    'request',
    'published',
    -5,
    'Earlier notice of trips',
    'Please announce trips outside the city at least three weeks ahead, so families can plan around school and work.',
  ],
  [
    'pp-7',
    'u-par1',
    'idea',
    'pending',
    -2,
    'A reading list for the holidays',
    'Members could recommend books to each other before the winter holidays. Parents could add a few suggestions as well.',
  ],
  [
    'pp-8',
    'u-par3',
    'request',
    'pending',
    -1,
    'Times of the national conference',
    'Could the programme of the national conference show the arrival and pick-up times for each day?',
  ],
  [
    'pp-9',
    'u-par2',
    'proposal',
    'rejected',
    -8,
    'Selling advertising in the newsletter',
    'Local businesses could pay for small advertisements in the chapter newsletter to fund trips.',
    'Advertising is not allowed in DeMolay publications.',
  ],
];

export function seedParentPosts(ctx: SeedContext): ParentPostRow[] {
  return POSTS.map(([id, authorId, kind, status, days, title, body, rejectReason]) => {
    const createdAt = daysFrom(ctx, days, 8);
    const decidedAt = status === 'pending' ? null : daysFrom(ctx, days + 1, 10);
    return {
      id,
      authorId,
      kind,
      title,
      body,
      status,
      createdAt,
      publishedAt: status === 'published' ? decidedAt : null,
      decidedBy: decidedAt ? 'u-admin' : null,
      decidedAt,
      rejectReason: rejectReason ?? null,
    };
  });
}
