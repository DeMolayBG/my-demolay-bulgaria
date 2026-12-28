import { describe, expect, it } from 'vitest';

import { findGaps, setupStillOpen } from './chapterSetup';

const progress = { deferrals: 0, completedAt: null };

describe('findGaps', () => {
  it('asks one question per empty office, the Chairman first', () => {
    expect(findGaps({ vacantOffices: ['sentinel', 'organist', 'chairman'] })).toEqual([
      { kind: 'office_holder', officeCode: 'chairman' },
      { kind: 'office_holder', officeCode: 'sentinel' },
      { kind: 'office_holder', officeCode: 'organist' },
    ]);
  });

  it('asks nothing when every office is filled', () => {
    expect(findGaps({ vacantOffices: [] })).toEqual([]);
  });

  it('keeps the step open until answered', () => {
    expect(setupStillOpen({ vacantOffices: ['sentinel'], progress })).toBe(true);
    expect(
      setupStillOpen({
        vacantOffices: ['sentinel'],
        progress: { deferrals: 3, completedAt: '2026-12-01T00:00:00Z' },
      }),
    ).toBe(false);
    expect(setupStillOpen({ vacantOffices: [], progress })).toBe(false);
  });
});
