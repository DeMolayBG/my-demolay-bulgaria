import { describe, expect, it } from 'vitest';

import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@/data/errors';
import { db } from '@/data/store';
import type { MinutesInput } from '@/domain/types/minutes';

import { auditEntries, notificationsOf, signInAs, signInAsUser } from '../testing';

import { createMockMinutesRepository } from './minutesRepository';

const minutes = createMockMinutesRepository();

const catchError = (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (e: unknown) => e,
  );

const draftInput = (overrides: Partial<MinutesInput> = {}): MinutesInput => ({
  meetingDate: '2026-11-14',
  place: 'Demo hall',
  eventId: null,
  openedInitiatoryAt: '18:30',
  openedDemolayAt: '18:45',
  closedAt: '20:00',
  visitorsWelcomedBy: null,
  agenda: { previousAdopted: true, otherMatters: 'Service day.' },
  money: {
    currency: 'EUR',
    openingBalanceCents: 1000,
    receivedCents: 500,
    spentCents: 200,
    balanceCents: 1300,
    balanceOn: '2026-11-14',
    balanceDiffers: false,
  },
  stations: [{ officeCode: 'mc', personId: null, userId: 'u-s01' }],
  attendance: [
    {
      personId: null,
      userId: 'u-member',
      group: 'member',
      status: 'present',
      visitor: null,
      jurisdiction: null,
    },
    {
      personId: null,
      userId: null,
      group: 'visitor',
      status: 'present',
      visitor: { name: 'Guest One', chapter: null },
      jurisdiction: null,
    },
  ],
  decisions: [],
  ballot: [{ candidateName: 'Demo Candidate', reading: 'vote', result: 'elected' }],
  ...overrides,
});

describe('mock minutesRepository', () => {
  it('lists the chapter minutes newest first; drafts only to those who handle them', async () => {
    signInAs('active_member');
    const member = await minutes.list({ chapterId: 'ch-1' });
    expect(member.every((m) => m.status === 'approved')).toBe(true);
    expect(member).toHaveLength(3);
    signInAs('chapter_secretary');
    const scribe = await minutes.list({ chapterId: 'ch-1' });
    expect(scribe.map((m) => m.status)).toEqual([
      'draft',
      'submitted',
      'approved',
      'approved',
      'approved',
    ]);
  });

  it('gives every chapter member the ballot (owner 2026-12-22) and parents nothing', async () => {
    signInAs('active_member');
    const read = await minutes.get('min-ch1-3');
    expect(read.ballot).toHaveLength(2);
    expect(read.ballotCounts.elected).toBe(1);
    expect(auditEntries('minutes.ballot_viewed', 'min-ch1-3')).toHaveLength(0);
    signInAs('parent');
    expect(await catchError(minutes.get('min-ch1-3'))).toBeInstanceOf(NotFoundError);
  });

  it('runs draft, submit, return, submit, approve; the drafter never approves', async () => {
    signInAs('chapter_secretary');
    const draft = await minutes.save(null, 'ch-1', draftInput());
    expect(draft.status).toBe('draft');
    expect(draft.number).toBeGreaterThan(0);
    expect(auditEntries('minutes.drafted', draft.id)).toHaveLength(1);
    const submitted = await minutes.submit(draft.id);
    expect(submitted.status).toBe('submitted');
    expect(await catchError(minutes.approve(draft.id))).toBeInstanceOf(ForbiddenError);

    // The MC approves; the Chairman only when the MC drafted or the seat is vacant.
    signInAs('chapter_chairman');
    expect(await catchError(minutes.approve(draft.id))).toBeInstanceOf(ForbiddenError);
    signInAsUser('u-s01');
    const returned = await minutes.returnToDraft(draft.id, 'Add the closing time.');
    expect(returned.status).toBe('draft');
    expect(notificationsOf('u-officer').some((n) => n.link?.entityId === draft.id)).toBe(true);

    signInAs('chapter_secretary');
    await minutes.submit(draft.id);
    expect(await catchError(minutes.save(draft.id, 'ch-1', draftInput()))).toBeInstanceOf(
      ConflictError,
    );
    signInAsUser('u-s01');
    const approved = await minutes.approve(draft.id);
    expect(approved.minutes.status).toBe('approved');
    expect(auditEntries('minutes.approved', draft.id)).toHaveLength(1);
  });

  it('refuses incomplete minutes and a wrong balance at submit', async () => {
    signInAs('chapter_secretary');
    const draft = await minutes.save(
      null,
      'ch-1',
      draftInput({
        place: '',
        closedAt: null,
        money: { ...draftInput().money, balanceCents: 999 },
      }),
    );
    const error = await catchError(minutes.submit(draft.id));
    expect(error).toBeInstanceOf(ValidationError);
    expect(Object.keys((error as ValidationError).fieldErrors ?? {}).sort()).toEqual(
      ['balanceCents', 'closedAt', 'place'].sort(),
    );
  });

  it('refuses a member drafting, and hides drafts from members', async () => {
    signInAs('active_member');
    expect(await catchError(minutes.save(null, 'ch-1', draftInput()))).toBeInstanceOf(
      ForbiddenError,
    );
    expect(await catchError(minutes.get('min-ch1-5'))).toBeInstanceOf(NotFoundError);
  });

  it('flags three unexcused absences (317.9) and an approved excuse ends the run', async () => {
    signInAs('chapter_chairman');
    const flags = await minutes.absenceFlags('ch-1');
    const marshal = flags.find((f) => f.officeCode === 'marshal');
    expect(marshal?.count).toBe(3);
    const newest = await minutes.get(marshal!.minutesIds[0]!);
    const row = newest.attendance.find((a) => a.person?.userId === 'u-s06')!;
    await minutes.approveExcuse(row.id, null);
    expect((await minutes.absenceFlags('ch-1')).some((f) => f.officeCode === 'marshal')).toBe(
      false,
    );
    signInAs('active_member');
    expect(await catchError(minutes.absenceFlags('ch-1'))).toBeInstanceOf(ForbiddenError);
  });

  it('lets only the sysadmin reopen approved minutes, with a reason', async () => {
    signInAs('chapter_chairman');
    expect(await catchError(minutes.reopen('min-ch1-1', 'A typo in the date.'))).toBeInstanceOf(
      ForbiddenError,
    );
    signInAs('sysadmin');
    const reopened = await minutes.reopen('min-ch1-1', 'A typo in the date.');
    expect(reopened.status).toBe('submitted');
    expect(db.get('minutes', 'min-ch1-1')?.approvedBy).toBeNull();
  });
});
