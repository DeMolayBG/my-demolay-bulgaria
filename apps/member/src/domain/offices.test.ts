import { describe, expect, it } from 'vitest';

import {
  CHAPTER_PANEL_OFFICES,
  OFFICE_ACCESS,
  STATION_OFFICES,
  addDays,
  canRecordOffice,
  capacitiesFromRoles,
  officePersonOk,
  officeTermState,
  recordersOf,
  termEnd,
  type OfficeRecordRequest,
  type OfficeRecordSubject,
} from './offices';
import { OFFICE_CODES } from './types/offices';

const subject = (overrides: Partial<OfficeRecordSubject> = {}): OfficeRecordSubject => ({
  userId: 'u-1',
  canRecordHere: true,
  canRecordAnywhere: true,
  isSysadmin: false,
  mayEndElected: false,
  capacities: [],
  ...overrides,
});

const request = (overrides: Partial<OfficeRecordRequest> = {}): OfficeRecordRequest => ({
  officeCode: 'treasurer',
  chapterId: 'ch-1',
  isSelf: false,
  basis: 'minutes',
  minutesDecide: () => true,
  ...overrides,
});

describe('office catalogue', () => {
  it('has 25 offices, 24 on the chapter panel and 23 stations', () => {
    expect(OFFICE_CODES).toHaveLength(25);
    expect(CHAPTER_PANEL_OFFICES).toHaveLength(24);
    expect(STATION_OFFICES).toHaveLength(23);
    expect(CHAPTER_PANEL_OFFICES).not.toContain('nat_mc');
  });

  it('gives access through exactly five offices', () => {
    expect([...OFFICE_ACCESS].sort()).toEqual(
      ['chairman', 'mc', 'nat_mc', 'scribe', 'treasurer'].sort(),
    );
  });

  it('names the recorders per office', () => {
    const five = ['mc', 'chairman', 'scribe', 'sc', 'jc', 'sysadmin'];
    expect(recordersOf('mc')).toEqual(['scribe_from_minutes', ...five]);
    expect(recordersOf('scribe')).toEqual(five);
    expect(recordersOf('sentinel')).toEqual(five);
    expect(recordersOf('nat_mc')).toEqual(['sysadmin']);
    expect(recordersOf('chairman')).toEqual(['sysadmin']);
  });

  it('maps roles to capacities', () => {
    expect(capacitiesFromRoles(['ch_mc', 'ch_sec'])).toEqual([
      'mc',
      'scribe_from_minutes',
      'scribe',
    ]);
    expect(capacitiesFromRoles(['ch_sc', 'ch_jc'])).toEqual(['sc', 'jc']);
    expect(capacitiesFromRoles(['ch_treas'])).toEqual([]);
  });

  it('maps open office terms to capacities, without the role', () => {
    expect(capacitiesFromRoles([], ['sc'])).toEqual(['sc']);
    expect(capacitiesFromRoles([], ['scribe', 'jc'])).toEqual([
      'scribe_from_minutes',
      'scribe',
      'jc',
    ]);
    expect(capacitiesFromRoles([], ['orator', 'treasurer'])).toEqual([]);
  });
});

describe('terms', () => {
  it('last exactly one year (Postgres month clamp)', () => {
    expect(termEnd('2026-03-01')).toBe('2027-02-28');
    expect(termEnd('2026-01-15')).toBe('2027-01-14');
    expect(termEnd('2024-02-29')).toBe('2025-02-27');
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
  });

  it('derive current, holding over and ended', () => {
    const open = { closedOn: null, endsOn: '2026-06-30' };
    expect(officeTermState(open, '2026-06-30')).toBe('current');
    expect(officeTermState(open, '2026-07-01')).toBe('holding_over');
    expect(officeTermState({ ...open, closedOn: '2026-05-01' }, '2026-05-02')).toBe('ended');
  });
});

describe('recorder rule (rule 1) in the SQL order', () => {
  it('missing_permission and scope_not_covered first', () => {
    expect(
      canRecordOffice(subject({ canRecordHere: false, canRecordAnywhere: false }), request()),
    ).toEqual({ allowed: false, reason: 'missing_permission' });
    expect(canRecordOffice(subject({ canRecordHere: false }), request()).reason).toBe(
      'scope_not_covered',
    );
  });

  it('lets the sysadmin record anything', () => {
    expect(
      canRecordOffice(
        subject({ isSysadmin: true }),
        request({ officeCode: 'nat_mc', chapterId: null, basis: 'admin' }),
      ),
    ).toEqual({ allowed: true, reason: null });
  });

  it('office_not_recordable for the wrong capacity or a sysadmin-only office', () => {
    const chairman = subject({ capacities: ['chairman'] });
    expect(canRecordOffice(chairman, request({ officeCode: 'chairman' })).reason).toBe(
      'office_not_recordable',
    );
    const scribe = subject({ capacities: ['scribe_from_minutes'] });
    expect(canRecordOffice(scribe, request({ officeCode: 'sentinel' })).reason).toBe(
      'office_not_recordable',
    );
    expect(canRecordOffice(scribe, request({ officeCode: 'treasurer' })).reason).toBe(
      'office_not_recordable',
    );
  });

  it('lets the five chapter recorders record every chapter office (owner, 2026-12-28)', () => {
    for (const capacity of ['mc', 'chairman', 'scribe', 'sc', 'jc'] as const) {
      const leader = subject({ capacities: [capacity] });
      for (const officeCode of STATION_OFFICES) {
        expect(canRecordOffice(leader, request({ officeCode })).allowed).toBe(true);
      }
    }
  });

  it('asks the minutes for the decision kind of the office, whoever records it', () => {
    const seen: string[][] = [];
    const minutesDecide = (kinds: readonly string[]) => {
      seen.push([...kinds]);
      return true;
    };
    const mc = subject({ capacities: ['mc'] });
    canRecordOffice(mc, request({ officeCode: 'sc', minutesDecide }));
    canRecordOffice(mc, request({ officeCode: 'scribe', minutesDecide }));
    canRecordOffice(
      subject({ capacities: ['chairman'] }),
      request({ officeCode: 'mc', minutesDecide }),
    );
    expect(seen).toEqual([['elected'], ['appointed'], ['elected']]);
  });

  it('self_action only for offices with access', () => {
    const chairman = subject({ capacities: ['chairman'] });
    expect(canRecordOffice(chairman, request({ officeCode: 'scribe', isSelf: true })).reason).toBe(
      'self_action',
    );
    const mc = subject({ capacities: ['mc'] });
    expect(canRecordOffice(mc, request({ officeCode: 'sentinel', isSelf: true })).allowed).toBe(
      true,
    );
  });

  it('minutes_required without minutes holding the right decision kind', () => {
    const scribe = subject({ capacities: ['scribe_from_minutes'] });
    const seen: string[][] = [];
    const result = canRecordOffice(
      scribe,
      request({
        officeCode: 'mc',
        minutesDecide: (kinds) => {
          seen.push([...kinds]);
          return false;
        },
      }),
    );
    expect(result.reason).toBe('minutes_required');
    expect(seen).toEqual([['elected']]);
    expect(
      canRecordOffice(subject({ capacities: ['chairman'] }), request({ basis: 'admin' })).reason,
    ).toBe('minutes_required');
  });

  it('the gap path lets the Chairman and the MC record any chapter office', () => {
    const chairman = subject({ capacities: ['chairman'] });
    expect(
      canRecordOffice(chairman, request({ officeCode: 'mc', viaGap: true, basis: 'gap_answer' })),
    ).toEqual({ allowed: true, reason: null });
    expect(
      canRecordOffice(
        chairman,
        request({ officeCode: 'chairman', viaGap: true, basis: 'gap_answer' }),
      ).reason,
    ).toBe('office_not_recordable');
  });
});

describe('eligibility (rule 2)', () => {
  const active = { chapterId: 'ch-1', status: 'active', memberType: 'active', age: 17 };
  it('takes active members for most offices, any member for the Treasurer', () => {
    expect(officePersonOk('sentinel', 'ch-1', active)).toBeNull();
    expect(officePersonOk('sentinel', 'ch-1', { ...active, memberType: 'senior' })).toBe(
      'not_active_member',
    );
    expect(officePersonOk('treasurer', 'ch-1', { ...active, memberType: 'senior' })).toBeNull();
  });

  it('wants an adult, a senior or an advisor as Scribe and an advisor as Chairman', () => {
    expect(officePersonOk('scribe', 'ch-1', active)).toBe('not_adult_or_advisor');
    expect(officePersonOk('scribe', 'ch-1', { ...active, age: 18 })).toBeNull();
    expect(officePersonOk('chairman', 'ch-1', { ...active, age: 30 })).toBe('not_advisor');
    expect(officePersonOk('chairman', 'ch-1', { ...active, memberType: 'advisor' })).toBeNull();
  });

  it('refuses another chapter, inactive people and parents', () => {
    expect(officePersonOk('sentinel', 'ch-2', active)).toBe('other_chapter');
    expect(officePersonOk('sentinel', 'ch-1', { ...active, status: 'suspended' })).toBe('inactive');
    expect(officePersonOk('sentinel', 'ch-1', { ...active, memberType: 'parent' })).toBe('parent');
    expect(officePersonOk('sentinel', 'ch-1', null)).toBe('not_found');
  });
});
