import { describe, expect, it } from 'vitest';

import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@/data/errors';
import { db } from '@/data/store';
import type { ResourceSubmitInput } from '@/domain';

import { auditEntries, signInAs } from '../testing';
import { createMockResourceRepository } from './resourceRepository';

const resources = createMockResourceRepository();

function input(over: Partial<ResourceSubmitInput> = {}): ResourceSubmitInput {
  return {
    translations: {
      en: { title: 'Fictional minutes', description: 'A fictional file.' },
      bg: { title: '', description: '' },
    },
    category: 'forms',
    language: 'both',
    version: '1.0',
    consent: false,
    ...over,
  };
}

const pdf = (name = 'minutes.pdf', size = 4000) =>
  new File([new Uint8Array(size)], name, { type: 'application/pdf' });

describe('mock library submissions', () => {
  it('stores a pending item in the member chapter, audits it and tells the approvers only', async () => {
    const session = signInAs('active_member');
    const before = db.list('notifications').length;
    const item = await resources.submit(input(), pdf());
    expect(item.status).toBe('pending');
    expect(item.chapterId).toBe(session.subject.homeChapterId);
    expect(auditEntries('resource.submitted')).toHaveLength(1);
    const notes = db.list('notifications').slice(before);
    expect(notes.length).toBeGreaterThan(0);
    for (const note of notes) {
      expect(note.category).toBe('approvals');
      expect(JSON.stringify(note)).not.toContain('minutes.pdf');
      expect(JSON.stringify(note)).not.toContain('Fictional minutes');
    }
  });

  it('takes the chapter by-laws from the people who answer "About your chapter", not from a member', async () => {
    signInAs('active_member');
    await expect(
      resources.submit(input({ category: 'bylaws' }), pdf('bylaws.pdf')),
    ).rejects.toMatchObject({ fieldErrors: { category: 'libraryDb.errors.categoryNotAllowed' } });
    const session = signInAs('chapter_chairman');
    const item = await resources.submit(input({ category: 'bylaws' }), pdf('bylaws.pdf'));
    expect(item).toMatchObject({
      status: 'pending',
      category: 'bylaws',
      chapterId: session.subject.homeChapterId,
    });
  });

  it('hides a pending item from other members and the library list', async () => {
    signInAs('active_member');
    const item = await resources.submit(input(), pdf());
    expect((await resources.list()).some((r) => r.id === item.id)).toBe(false);
    signInAs('chapter_secretary');
    await expect(resources.get(item.id)).rejects.toBeInstanceOf(NotFoundError);
    signInAs('chapter_chairman');
    expect((await resources.get(item.id)).status).toBe('pending');
  });

  it('refuses the categories, types and sizes members may not use, and a missing consent', async () => {
    signInAs('active_member');
    await expect(resources.submit(input({ category: 'rituals' }), pdf())).rejects.toBeInstanceOf(
      ValidationError,
    );
    await expect(resources.submit(input(), pdf('logo.svg'))).rejects.toBeInstanceOf(
      ValidationError,
    );
    await expect(
      resources.submit(input(), pdf('big.pdf', 25 * 1024 * 1024 + 1)),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      resources.submit(input({ category: 'events' }), pdf('photo.jpg')),
    ).rejects.toMatchObject({ fieldErrors: { consent: 'libraryDb.errors.consentRequired' } });
  });

  it('confines a parent to the parents section', async () => {
    signInAs('parent');
    await expect(resources.submit(input(), pdf())).rejects.toBeInstanceOf(ValidationError);
    const item = await resources.submit(input({ category: 'parents' }), pdf());
    expect(item.chapterId).toBeNull();
    signInAs('chapter_chairman');
    await expect(resources.approve(item.id)).rejects.toBeInstanceOf(ForbiddenError);
    signInAs('sysadmin');
    expect((await resources.approve(item.id)).status).toBe('active');
  });

  it('lets the Chairman approve and reject, never their own item, and keeps the reason for the uploader', async () => {
    signInAs('active_member');
    const a = await resources.submit(input(), pdf());
    const b = await resources.submit(input(), pdf());
    signInAs('chapter_chairman');
    const own = await resources.submit(input(), pdf());
    await expect(resources.approve(own.id)).rejects.toMatchObject({
      messageKey: 'libraryDb.errors.ownItem',
    });
    expect((await resources.listPending()).items.map((i) => i.resource.id)).toEqual(
      expect.arrayContaining([a.id, b.id]),
    );
    expect((await resources.approve(a.id)).status).toBe('active');
    await expect(resources.reject(b.id, 'no')).rejects.toBeInstanceOf(ValidationError);
    expect((await resources.reject(b.id, 'Not for the library.')).status).toBe('rejected');
    await expect(resources.approve(a.id)).rejects.toBeInstanceOf(ConflictError);
    const rejectedNote = db
      .list('notifications')
      .find(
        (n) =>
          n.title.kind === 'key' && n.title.key === 'messages.notifications.resourceRejected.title',
      );
    expect(JSON.stringify(rejectedNote)).not.toContain('Not for the library');
    signInAs('active_member');
    const mine = await resources.listMine();
    expect(mine.find((i) => i.resource.id === b.id)).toMatchObject({
      state: 'rejected',
      reason: 'Not for the library.',
    });
    expect(mine.find((i) => i.resource.id === a.id)?.state).toBe('approved');
  });

  it('lets only the uploader withdraw, only while pending', async () => {
    signInAs('active_member');
    const item = await resources.submit(input(), pdf());
    signInAs('chapter_chairman');
    await expect(resources.withdraw(item.id)).rejects.toBeInstanceOf(ForbiddenError);
    signInAs('active_member');
    expect((await resources.withdraw(item.id)).status).toBe('rejected');
    await expect(resources.withdraw(item.id)).rejects.toBeInstanceOf(ConflictError);
    expect((await resources.listMine()).find((i) => i.resource.id === item.id)?.state).toBe(
      'withdrawn',
    );
  });

  it('caps a member at ten pending items and refuses a queue to a member', async () => {
    signInAs('active_member');
    const pending = db.list('resources').filter((r) => r.status === 'pending').length;
    for (let i = pending; i < 10; i += 1) await resources.submit(input(), pdf());
    await expect(resources.submit(input(), pdf())).rejects.toBeInstanceOf(ConflictError);
    await expect(resources.listPending()).rejects.toBeInstanceOf(ForbiddenError);
  });
});
