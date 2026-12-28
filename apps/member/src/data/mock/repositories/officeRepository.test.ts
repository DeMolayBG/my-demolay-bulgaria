import { describe, expect, it } from 'vitest';

import { can } from '@/auth/policy';
import { ForbiddenError, NotFoundError } from '@/data/errors';
import { db, requireSubject } from '@/data/store';
import type { RecordOfficeInput } from '@/domain/types/offices';
import { toSofiaDateKey } from '@/i18n/format';
import { clock } from '@/lib/clock';

import { auditEntries, notificationsOf, signInAs, signInAsUser } from '../testing';

import { createMockMinutesRepository } from './minutesRepository';
import { createMockOfficeRepository } from './officeRepository';

const offices = createMockOfficeRepository();
const today = () => toSofiaDateKey(clock.now());

const catchError = (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (e: unknown) => e,
  );

const input = (overrides: Partial<RecordOfficeInput> = {}): RecordOfficeInput => ({
  chapterId: 'ch-1',
  officeCode: 'treasurer',
  personId: null,
  userId: 'u-s04',
  startsOn: today(),
  basis: 'minutes',
  minutesId: 'min-ch1-3',
  ...overrides,
});

async function refusal(promise: Promise<unknown>) {
  const error = await catchError(promise);
  expect(error).toBeInstanceOf(ForbiddenError);
  return (error as ForbiddenError).reason;
}

describe('mock officeRepository: reads', () => {
  it('gives every chapter reader the 24 offices in order, without history or basis', async () => {
    signInAs('active_member');
    const officers = await offices.listOfficers('ch-1');
    expect(officers.slots).toHaveLength(24);
    expect(officers.slots[0]?.officeCode).toBe('mc');
    expect(officers.slots.at(-1)?.officeCode).toBe('chairman');
    expect(officers.canSeeHistory).toBe(false);
    const held = officers.slots.filter((s) => s.term);
    expect(held.length).toBeGreaterThan(0);
    expect(held.every((s) => s.term?.basis === null && s.term.recordedBy === null)).toBe(true);
    expect(JSON.stringify(officers)).not.toMatch(/@|\+359/);
  });

  it('shows the basis and history to recorders', async () => {
    signInAs('chapter_chairman');
    const officers = await offices.listOfficers('ch-1');
    expect(officers.canSeeHistory).toBe(true);
    expect(officers.slots.find((s) => s.term)?.term?.basis).toBe('admin');
  });

  it('refuses a parent, and an unknown chapter', async () => {
    signInAs('parent');
    expect(await catchError(offices.listOfficers('ch-1'))).toBeInstanceOf(ForbiddenError);
    signInAs('active_member');
    expect(await catchError(offices.listOfficers('ch-nope'))).toBeInstanceOf(NotFoundError);
  });

  it('shows a term past its end with no successor as holding over (317.8)', async () => {
    signInAs('sysadmin');
    const officers = await offices.listOfficers('ch-2');
    expect(officers.slots.find((s) => s.officeCode === 'mc')?.term?.state).toBe('holding_over');
  });
});

describe('mock officeRepository: the recorder rule (rule 1, SQL order)', () => {
  it('refuses without office.record (missing_permission)', async () => {
    signInAs('active_member');
    expect(await refusal(offices.recordOffice(input()))).toBe('missing_permission');
  });

  it('refuses another chapter (scope_not_covered)', async () => {
    signInAs('chapter_chairman');
    expect(await refusal(offices.recordOffice(input({ chapterId: 'ch-2' })))).toBe(
      'scope_not_covered',
    );
  });

  it('refuses the Chairman office to the chapter recorders (office_not_recordable)', async () => {
    signInAs('chapter_chairman');
    expect(
      await refusal(offices.recordOffice(input({ officeCode: 'chairman', userId: 'u-advisor' }))),
    ).toBe('office_not_recordable');
    signInAs('chapter_secretary');
    expect(
      await refusal(offices.recordOffice(input({ officeCode: 'chairman', userId: 'u-s04' }))),
    ).toBe('office_not_recordable');
  });

  it('refuses recording oneself in an office with access (self_action)', async () => {
    signInAs('chapter_chairman');
    expect(
      await refusal(offices.recordOffice(input({ officeCode: 'scribe', userId: 'u-advisor' }))),
    ).toBe('self_action');
  });

  it('refuses without approved minutes holding the decision (minutes_required)', async () => {
    signInAs('chapter_chairman');
    expect(await refusal(offices.recordOffice(input({ minutesId: 'min-ch1-4' })))).toBe(
      'minutes_required',
    );
    expect(await refusal(offices.recordOffice(input({ userId: 'u-s07' })))).toBe(
      'minutes_required',
    );
    expect(
      await refusal(
        offices.recordOffice(input({ basis: 'admin', minutesId: null, reason: 'x'.repeat(10) })),
      ),
    ).toBe('minutes_required');
  });

  it('checkRecord gives the same reasons, for display', async () => {
    signInAs('chapter_chairman');
    expect(await offices.checkRecord(input())).toEqual({ allowed: true, reason: null });
    expect(await offices.checkRecord(input({ officeCode: 'chairman' }))).toEqual({
      allowed: false,
      reason: 'office_not_recordable',
    });
  });

  it('lets the five chapter recorders record every chapter office (owner, 2026-12-28)', async () => {
    // the Chairman and the Scribe personas, u-s01 the seeded Master Councilor and u-s03 the seeded
    // Junior Councilor of ch-1
    for (const signIn of [
      () => signInAs('chapter_chairman'),
      () => signInAs('chapter_secretary'),
      () => signInAsUser('u-s01'),
      () => signInAsUser('u-s03'),
    ]) {
      signIn();
      // the minutes min-ch1-3 appoint u-s04 Treasurer
      expect(await offices.checkRecord(input())).toEqual({ allowed: true, reason: null });
      // without an elected decision for the MC, the reason is the minutes, not the capacity
      expect((await offices.checkRecord(input({ officeCode: 'mc' }))).reason).toBe(
        'minutes_required',
      );
    }
  });
});

describe('mock officeRepository: recording', () => {
  it('records from minutes, closes the old term and moves the role (rules 3 and 4)', async () => {
    // The sysadmin records a Treasurer in the app, so the term projects ch_treas.
    signInAs('sysadmin');
    const first = await offices.recordOffice(
      input({ userId: 'u-s07', basis: 'admin', minutesId: null, reason: 'Interim Treasurer.' }),
    );
    expect(first.projectedRole).toBe('ch_treas');
    const s07 = () =>
      db.find(
        'roleAssignments',
        (r) => r.userId === 'u-s07' && r.role === 'ch_treas' && !r.endedAt,
      );
    expect(s07()).toHaveLength(1);

    signInAs('chapter_chairman');
    const before = auditEntries('office.recorded').length;
    const result = await offices.recordOffice(input());
    expect(result.closedTermId).toBe(first.term.id);
    expect(result.projectedRole).toBe('ch_treas');
    expect(db.get('officeTerms', first.term.id)?.closeReason).toBe('succeeded');
    expect(s07()).toHaveLength(0);
    expect(
      db
        .find('roleAssignments', (r) => r.userId === 'u-s04' && r.role === 'ch_treas' && !r.endedAt)
        .map((r) => r.source),
    ).toContain('office');
    expect(auditEntries('office.recorded')).toHaveLength(before + 1);
    const entry = auditEntries('office.recorded')[0]!;
    expect(JSON.stringify(entry.metadata)).not.toMatch(/Hristov|Христов|@/);
    expect(notificationsOf('u-s04').some((n) => n.link?.entityId === result.term.id)).toBe(true);
    expect(result.term.endsOn > result.term.startsOn).toBe(true);
  });

  it('lets the sysadmin record the national office with a reason', async () => {
    signInAs('sysadmin');
    const result = await offices.recordOffice(
      input({
        chapterId: null,
        officeCode: 'nat_mc',
        userId: 'u-s01',
        basis: 'admin',
        minutesId: null,
        reason: 'Elected at the national conclave.',
      }),
    );
    expect(result.term.chapterId).toBeNull();
    const terms = await offices.listTerms({ chapterId: null, officeCode: 'nat_mc' });
    expect(terms.map((t) => t.id)).toContain(result.term.id);
  });

  it('ends an office with its role, keeps the history and notifies the holder', async () => {
    signInAs('chapter_chairman');
    const { term } = await offices.recordOffice(input());
    const ended = await offices.endOffice(term.id, { reason: 'resigned', note: null });
    expect(ended.state).toBe('ended');
    expect(ended.closeReason).toBe('resigned');
    const subject = requireSubject();
    expect(subject.userId).toBe('u-advisor');
    expect(
      db.find('roleAssignments', (r) => r.officeTermId === term.id && !r.endedAt),
    ).toHaveLength(0);
    expect(auditEntries('office.ended', term.id)).toHaveLength(1);
    const history = await offices.listTerms({
      chapterId: 'ch-1',
      officeCode: 'treasurer',
      includeEnded: true,
    });
    expect(history.some((t) => t.id === term.id && t.state === 'ended')).toBe(true);
  });

  it('lets only a sysadmin or the EO end an elected office early (owner 2026-12-28)', async () => {
    signInAs('sysadmin');
    const term = (await offices.listTerms({ chapterId: 'ch-1', officeCode: 'mc' }))[0]!;
    signInAs('chapter_chairman');
    expect(await refusal(offices.endOffice(term.id, { reason: 'resigned', note: null }))).toBe(
      'office_not_recordable',
    );
    signInAs('chapter_secretary');
    expect(await refusal(offices.endOffice(term.id, { reason: 'resigned', note: null }))).toBe(
      'minutes_required',
    );
    signInAs('sysadmin');
    const ended = await offices.endOffice(term.id, { reason: 'resigned', note: null });
    expect(ended.state).toBe('ended');
  });

  it('gives the new holder the permissions at once', async () => {
    signInAs('chapter_chairman');
    await offices.recordOffice(input());
    const s04Roles = db.find('roleAssignments', (r) => r.userId === 'u-s04' && !r.endedAt);
    expect(s04Roles.some((r) => r.role === 'ch_treas')).toBe(true);
    expect(
      can({ ...requireSubject(), userId: 'u-s04', roles: s04Roles }, 'payment.record', {
        chapterId: 'ch-1',
      }),
    ).toBe(true);
  });
});

describe('mock officeRepository: recorders read what they record (20260101940100)', () => {
  it('gives the Junior Councilor the history and the absence flags, a member neither', async () => {
    const minutes = createMockMinutesRepository();
    signInAsUser('u-s03');
    expect((await offices.listOfficers('ch-1')).canSeeHistory).toBe(true);
    await expect(minutes.absenceFlags('ch-1')).resolves.toBeInstanceOf(Array);
    signInAs('active_member');
    expect((await offices.listOfficers('ch-1')).canSeeHistory).toBe(false);
    expect(await catchError(minutes.absenceFlags('ch-1'))).toBeInstanceOf(ForbiddenError);
  });
});
