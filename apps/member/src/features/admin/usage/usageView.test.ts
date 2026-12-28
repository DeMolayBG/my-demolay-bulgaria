import { describe, expect, it } from 'vitest';

import {
  addDays,
  daysBetween,
  isValidRange,
  matchPreset,
  parseUsageQuery,
  presetRange,
  seriesPoints,
  serializeUsageQuery,
  sofiaToday,
  toUsageRange,
} from './usageView';

describe('usageView', () => {
  it('round-trips the URL state and drops the defaults', () => {
    const params = new URLSearchParams(
      'from=2026-11-01&to=2026-11-30&view=cities&minors=0&user=u-1&feature=news',
    );
    const state = parseUsageQuery(params);
    expect(state).toEqual({
      from: '2026-11-01',
      to: '2026-11-30',
      view: 'cities',
      chapter: null,
      feature: 'news',
      user: 'u-1',
      includeMinors: false,
    });
    expect(parseUsageQuery(serializeUsageQuery(state))).toEqual(state);
    expect(serializeUsageQuery(parseUsageQuery(new URLSearchParams())).toString()).toBe('');
  });

  it('ignores an unknown view, an impossible day and a range over 400 days', () => {
    expect(parseUsageQuery(new URLSearchParams('view=export')).view).toBe('overview');
    expect(parseUsageQuery(new URLSearchParams('from=2026-02-30&to=2026-03-01')).from).toBeNull();
    expect(parseUsageQuery(new URLSearchParams('from=2025-01-01&to=2026-12-01')).from).toBeNull();
    expect(isValidRange('2026-12-01', '2026-11-01')).toBe(false);
    expect(isValidRange('2025-11-01', '2026-12-04')).toBe(true);
  });

  it('uses Sofia days across the daylight-saving change', () => {
    // 22:30 UTC on 25 October 2026 is already the 26th in Sofia (UTC+2 after the change).
    expect(sofiaToday(new Date('2026-10-25T22:30:00Z'))).toBe('2026-10-26');
    // 21:30 UTC on 28 March 2026 is still the 28th in Sofia (UTC+2 before the change).
    expect(sofiaToday(new Date('2026-03-28T21:30:00Z'))).toBe('2026-03-28');
    expect(addDays('2026-03-28', 2)).toBe('2026-03-30');
    expect(daysBetween('2026-10-24', '2026-10-27')).toBe(4);
  });

  it('builds the presets ending today and recognises them', () => {
    const now = new Date('2026-12-24T10:00:00Z');
    expect(presetRange('7d', now)).toEqual({ from: '2026-12-18', to: '2026-12-24' });
    expect(matchPreset('2026-11-25', '2026-12-24', now)).toBe('30d');
    expect(matchPreset('2026-11-26', '2026-12-24', now)).toBeNull();
    const state = parseUsageQuery(new URLSearchParams());
    expect(toUsageRange(state, now)).toEqual({
      from: '2026-11-25',
      to: '2026-12-24',
      includeMinors: true,
    });
  });

  it('places series points scaled to the highest value', () => {
    const points = seriesPoints(
      [
        { day: '2026-12-01', users: 2 },
        { day: '2026-12-02', users: 4 },
      ],
      100,
      50,
    );
    expect(points.map((p) => [p.x, p.height])).toEqual([
      [25, 25],
      [75, 50],
    ]);
    expect(seriesPoints([{ day: '2026-12-01', users: 0 }], 10, 10)[0]?.height).toBe(0);
    expect(seriesPoints([], 10, 10)).toEqual([]);
  });
});
