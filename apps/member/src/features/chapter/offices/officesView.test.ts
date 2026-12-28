import { describe, expect, it } from 'vitest';

import type { Subject } from '@/domain';
import type { ChapterOfficers } from '@/domain/types/offices';

import { heldOfficesOf, mayEnd, mayRecord, recordSubjectOf } from './officesView';

const officers = (startsOn: string): ChapterOfficers =>
  ({
    chapterId: 'ch-1',
    canSeeHistory: false,
    slots: [
      { officeCode: 'sc', term: { startsOn, holder: { userId: 'u-x' } } },
      { officeCode: 'orator', term: { startsOn, holder: { userId: 'u-other' } } },
      { officeCode: 'jc', term: null },
    ],
  }) as unknown as ChapterOfficers;

describe('the Offices page reads open terms like the server (20260101940090)', () => {
  it('takes the started open terms of the user', () => {
    expect(heldOfficesOf(officers('2026-12-01'), 'u-x', '2026-12-28')).toEqual(['sc']);
    expect(heldOfficesOf(officers('2027-01-05'), 'u-x', '2026-12-28')).toEqual([]);
    expect(heldOfficesOf(undefined, 'u-x', '2026-12-28')).toEqual([]);
  });

  it('lets a Senior Councilor by term, without the role, record and end', () => {
    const subject: Subject = {
      userId: 'u-x',
      memberType: 'active',
      accountStatus: 'active',
      homeChapterId: 'ch-1',
      linkedMemberIds: [],
      roles: [],
      specialAssignments: [],
    };
    expect(mayRecord(recordSubjectOf(subject, 'ch-1'), 'orator', 'ch-1')).toBe(false);
    const who = recordSubjectOf(subject, 'ch-1', ['sc']);
    expect(who.canRecordHere).toBe(true);
    expect(who.capacities).toEqual(['sc']);
    expect(mayRecord(who, 'orator', 'ch-1')).toBe(true);
  });
});

describe('ending an elected office early (owner 2026-12-28, 20260101940110)', () => {
  const base: Subject = {
    userId: 'u-y',
    memberType: 'advisor',
    accountStatus: 'active',
    homeChapterId: 'ch-1',
    linkedMemberIds: [],
    roles: [],
    specialAssignments: [],
  };
  const chapterRole = (role: 'ch_chairman' | 'ch_mc' | 'ch_sec') => ({
    role,
    scope: { level: 'chapter' as const, chapterIds: ['ch-1'] },
  });

  it('hides End on the MC, SC and JC for the recorders, keeps it on the appointed offices', () => {
    for (const role of ['ch_chairman', 'ch_mc'] as const) {
      const who = recordSubjectOf({ ...base, roles: [chapterRole(role)] } as Subject, 'ch-1');
      for (const office of ['mc', 'sc', 'jc'] as const) expect(mayEnd(who, office)).toBe(false);
      expect(mayEnd(who, 'orator')).toBe(true);
    }
  });

  it('keeps End for the Scribe, who ends an elected office from approved minutes', () => {
    const who = recordSubjectOf({ ...base, roles: [chapterRole('ch_sec')] } as Subject, 'ch-1');
    expect(mayEnd(who, 'mc')).toBe(true);
  });

  it('shows End on an elected office to the Executive Officer and the sysadmin', () => {
    const eo = recordSubjectOf(
      { ...base, roles: [{ role: 'exec_director', scope: { level: 'national' } }] } as Subject,
      'ch-1',
    );
    expect(eo.mayEndElected).toBe(true);
    expect(mayEnd(eo, 'sc')).toBe(true);
    const admin = recordSubjectOf(
      { ...base, roles: [{ role: 'sysadmin', scope: { level: 'system' } }] } as Subject,
      'ch-1',
    );
    expect(mayEnd(admin, 'jc')).toBe(true);
  });
});
