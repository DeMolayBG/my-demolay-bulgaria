import { describe, expect, it } from 'vitest';

import { db } from '@/data/store';

import { createMockEventRepository } from '../repositories/eventRepository';
import { signInAs } from '../testing';
import { followedChapterId, parentChapterIds, questionnaireChapterIds } from './parentChapters';

/** An active, non-parent member of ch-2 in the seed. */
function memberOfCh2() {
  const member = db.find(
    'members',
    (m) =>
      m.chapterId === 'ch-2' &&
      m.memberType === 'active' &&
      db.get('users', m.userId)?.status === 'active',
  )[0];
  if (!member) throw new Error('the seed has an active ch-2 member');
  return member;
}

describe("a parent's chapter follows the linked child (owner 2027-01-02)", () => {
  it('lists the children’s chapters in link order and follows the first link', () => {
    const child = memberOfCh2();
    const parent = db.require('members', 'u-parent', 'member');
    expect(parentChapterIds(parent)).toEqual(['ch-1']);
    const both = { ...parent, linkedMemberIds: [...parent.linkedMemberIds, child.userId] };
    expect(parentChapterIds(both)).toEqual(['ch-1', 'ch-2']);
    expect(questionnaireChapterIds(both)).toEqual(['ch-1', 'ch-2']);
    expect(followedChapterId(both)).toBe('ch-1');
    const moved = { ...parent, linkedMemberIds: [child.userId] };
    expect(followedChapterId(moved)).toBe('ch-2');
    // no child left: the own chapter stays
    expect(followedChapterId({ ...parent, linkedMemberIds: [] })).toBe(parent.chapterId);
    expect(questionnaireChapterIds({ ...parent, linkedMemberIds: [] })).toEqual([parent.chapterId]);
  });

  it('lets a parent with children in two chapters list the events of both', async () => {
    const child = memberOfCh2();
    signInAs('parent');
    const repo = createMockEventRepository();
    const before = await repo.list({ when: 'all' });
    expect(before.some((e) => e.chapterId === 'ch-2')).toBe(false);
    db.update('members', 'u-parent', (m) => ({
      ...m,
      linkedMemberIds: [...m.linkedMemberIds, child.userId],
    }));
    const after = await repo.list({ when: 'all' });
    expect(after.some((e) => e.chapterId === 'ch-2')).toBe(true);
    expect(after.some((e) => e.chapterId === 'ch-1')).toBe(true);
    expect(after.some((e) => e.chapterId !== null && !['ch-1', 'ch-2'].includes(e.chapterId))).toBe(
      false,
    );
  });
});
