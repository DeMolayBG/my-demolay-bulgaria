import { describe, expect, it } from 'vitest';

import type { ChapterOfficers, OfficeTermView } from '@/domain/types/offices';

import {
  attendanceCounts,
  centsFrom,
  centsText,
  expectedBalance,
  fromKey,
  keyOf,
  mayApprove,
  mayDraft,
} from './minutesView';

function officers(holders: Record<string, string>): ChapterOfficers {
  return {
    chapterId: 'ch-1',
    canSeeHistory: false,
    slots: (['mc', 'sc', 'jc', 'scribe', 'chairman'] as const).map((code) => ({
      officeCode: code,
      term: holders[code]
        ? ({ holder: { userId: holders[code] } } as unknown as OfficeTermView)
        : null,
    })),
  };
}

describe('mayDraft', () => {
  it('follows the grant, then an MC, SC or JC term while there is no Scribe', () => {
    expect(mayDraft(true, 'u-x', undefined)).toBe(true);
    expect(mayDraft(false, 'u-sc', officers({ sc: 'u-sc' }))).toBe(true);
    expect(mayDraft(false, 'u-sc', officers({ sc: 'u-sc', scribe: 'u-s' }))).toBe(false);
    expect(mayDraft(false, 'u-y', officers({ sc: 'u-sc' }))).toBe(false);
  });
});

describe('mayApprove', () => {
  const seats = officers({ mc: 'u-mc', chairman: 'u-ch' });
  it('never lets the drafter approve', () => {
    expect(mayApprove(true, true, 'u-a', 'u-a', seats)).toBe(false);
  });
  it('lets the MC and a system approver approve', () => {
    expect(mayApprove(true, false, 'u-mc', 'u-s', seats)).toBe(true);
    expect(mayApprove(true, true, 'u-admin', 'u-s', undefined)).toBe(true);
  });
  it('lets the Chairman approve only what the MC drafted, or with the MC seat vacant', () => {
    expect(mayApprove(true, false, 'u-ch', 'u-s', seats)).toBe(false);
    expect(mayApprove(true, false, 'u-ch', 'u-mc', seats)).toBe(true);
    expect(mayApprove(true, false, 'u-ch', 'u-s', officers({ chairman: 'u-ch' }))).toBe(true);
  });
  it('needs the grant', () => {
    expect(mayApprove(false, false, 'u-mc', 'u-s', seats)).toBe(false);
  });
});

describe('money and keys', () => {
  it('reads euro amounts with a comma or a point', () => {
    expect(centsFrom('12,50')).toBe(1250);
    expect(centsFrom('3.1')).toBe(310);
    expect(centsFrom(' ')).toBeNull();
    expect(centsFrom('abc')).toBeNull();
    expect(centsText(1250)).toBe('12.50');
    expect(centsText(null)).toBe('');
  });
  it('checks the balance only when all parts are known', () => {
    const money = {
      currency: 'EUR' as const,
      openingBalanceCents: 1000,
      receivedCents: 500,
      spentCents: 200,
      balanceDiffers: false,
    };
    expect(expectedBalance({ ...money, balanceCents: null, balanceOn: null })).toBe(1300);
    expect(
      expectedBalance({ ...money, spentCents: null, balanceCents: null, balanceOn: null }),
    ).toBeNull();
  });
  it('round-trips person keys and counts attendance', () => {
    expect(fromKey(keyOf({ personId: 'p1', userId: null }))).toEqual({
      personId: 'p1',
      userId: null,
    });
    expect(fromKey(keyOf({ personId: null, userId: 'u1' }))).toEqual({
      personId: null,
      userId: 'u1',
    });
    expect(
      attendanceCounts([{ status: 'present' }, { status: 'present' }, { status: 'absent' }]),
    ).toEqual({ present: 2, excused: 0, absent: 1 });
  });
});
