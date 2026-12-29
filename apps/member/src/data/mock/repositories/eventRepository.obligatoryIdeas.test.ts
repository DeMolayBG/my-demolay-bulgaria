import { describe, expect, it } from 'vitest';

import { ConflictError, ForbiddenError, ValidationError } from '@/data/errors';
import { DEMO_USER_IDS } from '@/data/mock/seed/demoAccounts';

import { auditEntries, notificationsOf, signInAs } from '../testing';
import { createMockEventRepository } from './eventRepository';

const events = createMockEventRepository();

/** Owner decisions of 2026-12-29 (20260101985110): anyone proposes, the EO and national staff decide. */
describe('mock obligatory-day ideas', () => {
  it('lets a member and a parent propose; each sees only the own proposals', async () => {
    signInAs('parent');
    const mine = await events.proposeObligatoryDayIdea('parents', '  A family picnic  ');
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ body: 'A family picnic', status: 'pending', proposer: null });
    signInAs('active_member');
    expect((await events.myObligatoryDayIdeas()).map((i) => i.body)).not.toContain(
      'A family picnic',
    );
  });

  it('refuses an empty idea and a sixth pending one', async () => {
    signInAs('chapter_secretary');
    await expect(events.proposeObligatoryDayIdea('comfort', '   ')).rejects.toBeInstanceOf(
      ValidationError,
    );
    for (let n = 1; n <= 5; n += 1) await events.proposeObligatoryDayIdea('comfort', `Idea ${n}`);
    await expect(events.proposeObligatoryDayIdea('comfort', 'Idea 6')).rejects.toMatchObject({
      formErrorKey: 'eventsDb.errors.tooManyIdeas',
    });
  });

  it('keeps the queue and the decisions to the editors', async () => {
    signInAs('chapter_chairman');
    await expect(events.obligatoryDayIdeaQueue()).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      events.decideObligatoryDayIdea('odi-comfort-1', { kind: 'reject', reason: '' }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      events.setObligatoryDayGuide('comfort', {
        window: { bg: 'x', en: 'x' },
        ideas: { bg: ['x'], en: ['x'] },
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    signInAs('national_coordinator');
    const queue = await events.obligatoryDayIdeaQueue();
    expect(queue.map((i) => i.id)).toEqual(['odi-comfort-1']);
    expect(queue[0]?.proposer?.id).toBe(DEMO_USER_IDS.active_member);
  });

  it('appends an approved idea in both languages, audits and notifies', async () => {
    signInAs('national_coordinator');
    const queue = await events.decideObligatoryDayIdea('odi-comfort-1', {
      kind: 'approve',
      bg: 'Коледни песни',
      en: 'Christmas carols',
    });
    expect(queue).toEqual([]);
    const comfort = (await events.obligatoryDayGuides()).find((g) => g.day === 'comfort');
    expect(comfort?.ideas.bg.at(-1)).toBe('Коледни песни');
    expect(comfort?.ideas.en.at(-1)).toBe('Christmas carols');
    expect(auditEntries('obligatory_day.idea_approved')[0]?.metadata).toEqual({
      day: 'comfort',
      proposalId: 'odi-comfort-1',
    });
    expect(notificationsOf(DEMO_USER_IDS.active_member)[0]).toMatchObject({
      category: 'approvals',
      title: { key: 'messages.notifications.obligatoryIdeaApproved.title' },
    });
    await expect(
      events.decideObligatoryDayIdea('odi-comfort-1', { kind: 'reject', reason: '' }),
    ).rejects.toBeInstanceOf(ConflictError);
    signInAs('active_member');
    expect((await events.myObligatoryDayIdeas())[0]?.status).toBe('approved');
  });

  it('rejects with a reason the proposer sees', async () => {
    signInAs('sysadmin');
    await events.decideObligatoryDayIdea('odi-comfort-1', { kind: 'reject', reason: 'Too late' });
    expect(auditEntries('obligatory_day.idea_rejected')).toHaveLength(1);
    signInAs('active_member');
    expect((await events.myObligatoryDayIdeas())[0]).toMatchObject({
      status: 'rejected',
      reason: 'Too late',
    });
  });

  it('refuses an approval when the day already has 12 ideas', async () => {
    signInAs('sysadmin');
    const twelve = Array.from({ length: 12 }, (_, n) => `Idea ${n + 1}`);
    await events.setObligatoryDayGuide('comfort', {
      window: { bg: 'Декември', en: 'December' },
      ideas: { bg: twelve, en: ['One'] },
    });
    await expect(
      events.decideObligatoryDayIdea('odi-comfort-1', { kind: 'approve', bg: 'x', en: 'x' }),
    ).rejects.toMatchObject({ formErrorKey: 'eventsDb.errors.guideFull' });
  });
});
