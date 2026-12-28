import { describe, expect, it } from 'vitest';

import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@/data/errors';
import { db } from '@/data/store';
import type { ParentPostInput } from '@/domain';

import { auditEntries, notificationsOf, signInAs, signInAsUser } from '../testing';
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
