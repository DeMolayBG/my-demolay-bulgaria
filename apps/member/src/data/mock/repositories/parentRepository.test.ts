import { afterEach, describe, expect, it } from 'vitest';

import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@/data/errors';
import { db } from '@/data/store';
import { resetClock, setClock } from '@/lib/clock';
import type { ParentPostInput } from '@/domain';

import { auditEntries, notificationsOf, signInAs, signInAsUser } from '../testing';
import { createMockEngagementRepository } from './engagementRepository';
import { createMockParentRepository } from './parentRepository';

const parents = createMockParentRepository();

const input = (over: Partial<ParentPostInput> = {}): ParentPostInput => ({
  kind: 'idea',
  title: 'Fictional garden day',
  body: 'A fictional idea for a garden day with families.',
  ...over,
});

describe('mock parents feed', () => {
  it('reads the seeded published posts, newest first, for every signed-in member type', async () => {
    for (const persona of ['active_member', 'parent', 'chapter_chairman'] as const) {
      signInAs(persona);
      const page = await parents.listPosts(null, 50);
      expect(page.items).toHaveLength(6);
      expect(page.items.every((post) => post.status === 'published')).toBe(true);
      expect(page.items.every((post) => post.rejectReason === null)).toBe(true);
      const dates = page.items.map((post) => post.publishedAt ?? '');
      expect([...dates].sort().reverse()).toEqual(dates);
    }
  });

  it('pages by publishedAt', async () => {
    signInAs('active_member');
    const first = await parents.listPosts(null, 4);
    expect(first.items).toHaveLength(4);
    expect(first.nextBefore).not.toBeNull();
    const second = await parents.listPosts(first.nextBefore, 4);
    expect(second.items).toHaveLength(2);
    expect(second.nextBefore).toBeNull();
  });

  it('lets only parents post, pending, audited, and tells the moderators without the title', async () => {
    signInAs('active_member');
    await expect(parents.submit(input())).rejects.toBeInstanceOf(ForbiddenError);
    signInAs('parent');
    const before = db.list('notifications').length;
    const post = await parents.submit(input());
    expect(post.status).toBe('pending');
    expect(auditEntries('parent_post.submitted', post.id)).toHaveLength(1);
    const notes = db.list('notifications').slice(before);
    expect(notes.length).toBeGreaterThan(0);
    for (const note of notes) {
      expect(JSON.stringify(note)).not.toContain('Fictional garden day');
    }
    expect(notes.map((note) => note.userId)).toContain('u-admin');
    expect(notes.map((note) => note.userId)).not.toContain('u-advisor');
  });

  it('checks the input and caps pending posts at five', async () => {
    signInAs('parent');
    await expect(parents.submit(input({ title: 'Hi' }))).rejects.toBeInstanceOf(ValidationError);
    for (let i = 0; i < 5; i += 1) await parents.submit(input({ title: `Fictional post ${i}` }));
    await expect(parents.submit(input())).rejects.toBeInstanceOf(ConflictError);
  });

  it('hides pending and rejected posts from other members', async () => {
    signInAs('active_member');
    await expect(parents.listPending()).rejects.toBeInstanceOf(ForbiddenError);
    signInAs('chapter_chairman');
    await expect(parents.listPending()).rejects.toBeInstanceOf(ForbiddenError);
    signInAs('sysadmin');
    const queue = await parents.listPending();
    expect(queue.items.map((post) => post.id)).toEqual(['pp-7', 'pp-8']);
    expect(queue.total).toBe(2);
  });

  it('approves and rejects without the reason in the notification, never one own post', async () => {
    signInAs('sysadmin');
    const approved = await parents.approve('pp-7');
    expect(approved.status).toBe('published');
    await expect(parents.approve('pp-7')).rejects.toBeInstanceOf(ConflictError);
    await expect(parents.reject('pp-8', 'No')).rejects.toBeInstanceOf(ValidationError);
    const rejected = await parents.reject('pp-8', 'Please write it as a proposal.');
    expect(rejected.status).toBe('rejected');
    expect(rejected.rejectReason).toBeNull();
    expect(JSON.stringify(notificationsOf('u-par3'))).not.toContain('Please write it');
    expect(auditEntries('parent_post.rejected', 'pp-8')).toHaveLength(1);
    signInAsUser('u-par3');
    const mine = await parents.listMine();
    expect(mine.find((post) => post.id === 'pp-8')?.rejectReason).toBe(
      'Please write it as a proposal.',
    );
  });

  it('lets the author withdraw while pending or published, nobody else', async () => {
    signInAs('parent');
    await expect(parents.withdraw('pp-2')).rejects.toBeInstanceOf(ForbiddenError);
    await expect(parents.withdraw('pp-7')).rejects.toBeInstanceOf(NotFoundError);
    const withdrawn = await parents.withdraw('pp-1');
    expect(withdrawn.status).toBe('withdrawn');
    signInAsUser('u-par2');
    await expect(parents.withdraw('pp-9')).rejects.toBeInstanceOf(ConflictError);
  });
});

describe('one parents’ post (get_parent_post)', () => {
  it('reads a published post for everyone, a pending one for its author and moderators only', async () => {
    signInAs('active_member');
    expect((await parents.get('pp-1')).status).toBe('published');
    await expect(parents.get('pp-7')).rejects.toBeInstanceOf(NotFoundError);
    signInAsUser('u-par1');
    expect((await parents.get('pp-7')).status).toBe('pending');
    signInAs('sysadmin');
    expect((await parents.get('pp-7')).rejectReason).toBeNull();
  });
});

describe('a parent’s phone switch for a linked minor (M2j decision 7)', () => {
  const engagement = createMockEngagementRepository();
  afterEach(() => resetClock());

  it('lists the linked minor for a parent and nobody for anyone else', async () => {
    signInAs('parent');
    const [child, ...rest] = await parents.minorPushList();
    expect(rest).toEqual([]);
    expect(child).toMatchObject({ childId: 'u-member', allOff: false, offCategories: [] });
    signInAs('active_member');
    expect(await parents.minorPushList()).toEqual([]);
  });

  it('turns categories off, audits the switches only, and the minor sees it', async () => {
    signInAs('parent');
    const saved = await parents.setMinorPush('u-member', false, ['events', 'chapter', 'events']);
    expect(saved.offCategories).toEqual(['chapter', 'events']);
    const [entry] = auditEntries('parent.minor_push_changed', 'u-member');
    expect(entry?.metadata).toEqual({ allOff: false, categories: ['chapter', 'events'] });
    signInAs('active_member');
    expect((await engagement.pushStatus(null)).parentOff).toEqual({
      allOff: false,
      categories: ['chapter', 'events'],
    });
  });

  it('stops even the test notification when everything is off', async () => {
    signInAs('active_member');
    db.upsert('pushDevices', {
      id: 'https://push.example.org/x',
      userId: 'u-member',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    expect((await engagement.pushTest()).queued).toBe(1);
    signInAs('parent');
    await parents.setMinorPush('u-member', true, []);
    signInAs('active_member');
    expect((await engagement.pushTest()).queued).toBe(0);
  });

  it('refuses a non-parent, another family’s child and a category without a phone switch', async () => {
    signInAs('active_member');
    await expect(parents.setMinorPush('u-member', true, [])).rejects.toBeInstanceOf(ForbiddenError);
    signInAs('parent');
    await expect(parents.setMinorPush('u-s03', true, [])).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      parents.setMinorPush('u-member', false, ['chat' as 'events']),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('lapses when the child turns 18', async () => {
    signInAs('parent');
    await parents.setMinorPush('u-member', true, []);
    setClock(new Date('2040-01-01T09:00:00Z'));
    signInAs('active_member');
    expect((await engagement.pushStatus(null)).parentOff).toBeNull();
    signInAs('parent');
    expect(await parents.minorPushList()).toEqual([]);
  });
});
