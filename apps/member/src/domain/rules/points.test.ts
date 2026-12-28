import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  POINTS_CATALOGUE,
  isMonday,
  isRecordable,
  planDoneEditable,
  planEditable,
  planScore,
  pointsCycle,
  pointsCycleWeek,
  pointsFor,
  pointsMonthOf,
  validTactics,
} from './points';

interface Golden {
  termStart: string;
  cycles: Array<{ on: string; cycle: number; week: number }>;
  points: Record<string, number>;
}

const golden = JSON.parse(
  readFileSync(
    path.join(import.meta.dirname, '../../../../../supabase/fixtures/points-rules.golden.json'),
    'utf8',
  ),
) as Golden;

describe('points rules: the golden file shared with 99_points_golden.sql', () => {
  it.each(golden.cycles)('$on is cycle $cycle, week $week', ({ on, cycle, week }) => {
    expect(pointsCycle(golden.termStart, on)).toBe(cycle);
    expect(pointsCycleWeek(golden.termStart, on)).toBe(week);
  });

  it('gives each activity the same points (official ×2)', () => {
    const mine = Object.fromEntries(
      POINTS_CATALOGUE.filter((c) => c.code !== 'discretion' && c.code !== 'exceptional').map(
        (c) => [c.code, pointsFor(c)],
      ),
    );
    expect(mine).toEqual(golden.points);
  });
});

describe('points rules', () => {
  it('never scores donations, posts, comments, confirmations or dues', () => {
    const codes = POINTS_CATALOGUE.map((c) => c.code as string);
    for (const never of [
      'donation',
      'time_resources',
      'post',
      'comment',
      'ack',
      'dues',
      'payment',
    ]) {
      expect(codes).not.toContain(never);
    }
  });

  it('records by hand only the recorded activities', () => {
    expect(isRecordable('logistics')).toBe(true);
    expect(isRecordable('ritual')).toBe(false);
    expect(isRecordable('exceptional')).toBe(false);
    expect(isRecordable('discretion')).toBe(false);
  });

  it('books in the month of the activity', () => {
    expect(pointsMonthOf('2026-12-31')).toBe('2026-12-01');
  });

  it('starts a week on Monday', () => {
    expect(isMonday('2026-12-14')).toBe(true);
    expect(isMonday('2026-12-15')).toBe(false);
  });

  it('scores a plan as done ÷ planned, never 0% for an empty plan', () => {
    expect(planScore([])).toBeNull();
    expect(
      planScore([
        { id: 'a', text: 'x', done: true },
        { id: 'b', text: 'y', done: false },
        { id: 'c', text: 'z', done: false },
        { id: 'd', text: 'w', done: false },
      ]),
    ).toBe(0.25);
  });

  it('locks the text after the Sunday after the week, and done after the review week', () => {
    expect(planEditable('2026-12-07', '2026-12-20')).toBe(true);
    expect(planEditable('2026-12-07', '2026-12-21')).toBe(false);
    expect(planDoneEditable('2026-09-01', '2026-12-14', '2027-01-10')).toBe(true);
    expect(planDoneEditable('2026-09-01', '2026-11-30', '2027-01-10')).toBe(false);
  });

  it('accepts at most 15 tactics of up to 140 characters', () => {
    const t = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ id: `t${i}`, text: 'Call', done: false }));
    expect(validTactics(t(15))).toBe(true);
    expect(validTactics(t(16))).toBe(false);
    expect(validTactics([{ id: 'a', text: ' ', done: false }])).toBe(false);
    expect(validTactics([{ id: 'a', text: 'x'.repeat(141), done: false }])).toBe(false);
  });
});
