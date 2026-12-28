import { describe, expect, it } from 'vitest';

import type { Subject } from '@/domain';
import type { ChapterOfficers } from '@/domain/types/offices';

import { heldOfficesOf, mayRecord, recordSubjectOf } from './officesView';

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
