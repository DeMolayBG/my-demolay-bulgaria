import { beforeEach, describe, expect, it } from 'vitest';

import { ConflictError, ForbiddenError, ValidationError } from '@/data/errors';
import { auditEntries, notificationsOf, signInAs } from '@/data/mock/testing';
import { db } from '@/data/store';

import { createMockCommentRepository } from './commentRepository';

const repo = createMockCommentRepository();
const HIKE = 'ann-ch1-vitosha-hike';
const CH2 = 'ann-ch2-unification-day';
const LEADERSHIP = 'ann-ch1-attendance-briefing';
const DRAFT = 'ann-ch1-draft-bazaar';

describe('mock comment repository', () => {
  beforeEach(() => signInAs('active_member'));

  it('lists a post oldest first; an ordinary reader sees the hidden one without body or author', async () => {
    const page = await repo.list('post', HIKE);
    expect(page.items.map((c) => c.id)).toEqual(['cmt-hike-1', 'cmt-hike-2', 'cmt-hike-3']);
    expect(page.items[2]).toMatchObject({
      hidden: true,
      body: null,
      author: null,
      hiddenReason: null,
    });
    expect(page.canHide).toBe(false);
    expect(page.canComment).toBe(true);
  });

  it('shows the body and the reason to the Chairman of the chapter, who may hide', async () => {
    signInAs('chapter_chairman');
    const page = await repo.list('post', HIKE);
    expect(page.canHide).toBe(true);
    expect(page.items[2]).toMatchObject({
      body: 'Off-topic remark (example).',
      hiddenReason: 'spam',
    });
  });

  it('refuses posts the caller cannot read, drafts, and a news post asked as a parents’ post', async () => {
    await expect(repo.list('post', CH2)).rejects.toMatchObject({
      messageKey: 'commentsDb.errors.notReadable',
    });
    await expect(repo.add('post', LEADERSHIP, 'Hi')).rejects.toBeInstanceOf(ForbiddenError);
    await expect(repo.add('post', DRAFT, 'Hi')).rejects.toBeInstanceOf(ForbiddenError);
    await expect(repo.add('parent_post', HIKE, 'Hi')).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('adds a trimmed comment, validates the body and notifies the post’s author once, without text', async () => {
    const before = db.count('notifications', (n) => n.userId === 'u-s02');
    const added = await repo.add('post', HIKE, '  See you there.  ');
    expect(added).toMatchObject({ body: 'See you there.', mine: true, hidden: false });
    await repo.add('post', HIKE, 'And bring tea.');
    const notes = db.find('notifications', (n) => n.userId === 'u-s02');
    expect(notes).toHaveLength(before + 1);
    expect(JSON.stringify(notes.at(-1))).not.toContain('See you there');
    await expect(repo.add('post', HIKE, '   ')).rejects.toBeInstanceOf(ValidationError);
    await expect(repo.add('post', HIKE, 'x'.repeat(1001))).rejects.toBeInstanceOf(ValidationError);
  });

  it('caps a member at 10 comments in 10 minutes', async () => {
    for (let i = 0; i < 10; i += 1) await repo.add('post', HIKE, `Comment ${i}`);
    await expect(repo.add('post', HIKE, 'One more')).rejects.toBeInstanceOf(ConflictError);
  });

  it('lets the author delete the own comment only, leaving a tombstone', async () => {
    signInAs('chapter_secretary');
    await expect(repo.remove('cmt-hike-1')).rejects.toBeInstanceOf(ForbiddenError);
    signInAs('active_member');
    const removed = await repo.remove('cmt-hike-1');
    expect(removed).toMatchObject({ deleted: true, body: null, author: null });
    expect(db.get('comments', 'cmt-hike-1')?.body).toBe('');
  });

  it('hides and shows again with one audit entry each and no text; others may not', async () => {
    await expect(repo.hide('cmt-hike-2', 'spam')).rejects.toBeInstanceOf(ForbiddenError);
    signInAs('chapter_treasurer');
    await expect(repo.hide('cmt-hike-2', 'spam')).rejects.toBeInstanceOf(ForbiddenError);
    signInAs('chapter_chairman');
    await repo.hide('cmt-hike-2', 'abuse');
    await repo.unhide('cmt-hike-2');
    const hidden = auditEntries('comment.hidden', 'cmt-hike-2');
    expect(hidden).toHaveLength(1);
    expect(auditEntries('comment.unhidden', 'cmt-hike-2')).toHaveLength(1);
    // The comment says "8:30", and so may the entry's own time.
    expect(JSON.stringify({ ...hidden[0], at: '' })).not.toContain('8:30');
    signInAs('sysadmin');
    await expect(repo.hide('cmt-hike-2', 'other')).resolves.toMatchObject({ hidden: true });
  });

  it('counts visible comments only, for readable posts only', async () => {
    const counts = await repo.counts('post', [HIKE, CH2, 'ann-nat-conference']);
    expect(counts).toEqual({ [HIKE]: 2, 'ann-nat-conference': 1 });
  });

  describe('parents’ posts (20260101985010)', () => {
    it('lets everyone who reads a published parents’ post read and add comments', async () => {
      const page = await repo.list('parent_post', 'pp-1');
      expect(page.items.map((c) => c.id)).toEqual(['cmt-pp1-1', 'cmt-pp1-2']);
      expect(page.canComment).toBe(true);
      expect(page.canHide).toBe(false);
      const added = await repo.add('parent_post', 'pp-1', ' Thank you for the idea. ');
      expect(added.body).toBe('Thank you for the idea.');
      expect(db.get('comments', added.id)).toMatchObject({ postId: null, parentPostId: 'pp-1' });
    });

    it('tells the parent author in the parents’ keys, once while unread', async () => {
      await repo.add('parent_post', 'pp-1', 'First.');
      await repo.add('parent_post', 'pp-1', 'Second.');
      const told = notificationsOf('u-parent').filter(
        (n) =>
          n.title.kind === 'key' &&
          n.title.key === 'commentsDb.notifications.newParentComment.title',
      );
      expect(told).toHaveLength(1);
      expect(told[0]?.link).toEqual({
        to: '/parents?post=pp-1',
        entityType: 'parent_post',
        entityId: 'pp-1',
      });
    });

    it('refuses a pending post and an unknown one, as the server does', async () => {
      await expect(repo.list('parent_post', 'pp-7')).rejects.toMatchObject({
        messageKey: 'commentsDb.errors.notReadable',
      });
      await expect(repo.list('parent_post', 'pp-404')).rejects.toMatchObject({
        messageKey: 'commentsDb.errors.notReadable',
      });
      signInAs('sysadmin');
      await expect(repo.add('parent_post', 'pp-7', 'Hi')).rejects.toMatchObject({
        messageKey: 'commentsDb.errors.postNotPublished',
      });
    });

    it('lets parents’ moderators and sysadmins hide, not a Chairman; the audit names the post only', async () => {
      signInAs('chapter_chairman');
      expect((await repo.list('parent_post', 'pp-1')).canHide).toBe(false);
      await expect(repo.hide('cmt-pp1-1', 'spam')).rejects.toBeInstanceOf(ForbiddenError);
      signInAs('sysadmin');
      expect((await repo.list('parent_post', 'pp-1')).canHide).toBe(true);
      await repo.hide('cmt-pp1-1', 'spam');
      const [entry] = auditEntries('comment.hidden', 'cmt-pp1-1');
      expect(entry?.metadata).toEqual({ parentPostId: 'pp-1', reason: 'spam' });
      expect(entry?.chapterId).toBeNull();
      signInAs('parent');
      const counts = await repo.counts('parent_post', ['pp-1', 'pp-7']);
      expect(counts).toEqual({ 'pp-1': 1 });
    });
  });
});
