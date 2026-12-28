import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { POINTS_ACTIVITY_CODES } from '../types/points';
import { POINTS_CATALOGUE } from './points';

/** The TypeScript catalogue repeats the rows of the catalogue migration, between its markers. */
describe('points catalogue', () => {
  const sql = readFileSync(
    path.join(
      import.meta.dirname,
      '../../../../../supabase/migrations/20260101995020_points_catalogue.sql',
    ),
    'utf8',
  );
  const block = /-- points_catalogue:begin([\s\S]*?)-- points_catalogue:end/.exec(sql)?.[1] ?? '';
  const rows = [
    ...block.matchAll(
      /\('([a-z_]+)', '((?:[^']|'')*)', '((?:[^']|'')*)', (\d+), (true|false), '(auto|recorded)', (?:'[a-z_]+'|null), (\d+)\)/g,
    ),
  ].map((m) => ({
    code: m[1],
    name: { bg: (m[2] ?? '').replaceAll("''", "'"), en: (m[3] ?? '').replaceAll("''", "'") },
    basePoints: Number(m[4]),
    official: m[5] === 'true',
    source: m[6],
    sortOrder: Number(m[7]),
    active: true,
  }));

  it('reads every SQL row', () => {
    expect(rows).toHaveLength(19);
  });

  it('matches the SQL rows', () => {
    const normalise = (s: string) => s.replaceAll('\u2019', "'");
    expect(
      POINTS_CATALOGUE.map((c) => ({ ...c, name: { bg: c.name.bg, en: normalise(c.name.en) } })),
    ).toEqual(rows);
  });

  it('lists the 17 activities in order, then the hidden rows', () => {
    expect(POINTS_CATALOGUE.slice(0, 17).map((c) => c.code)).toEqual([...POINTS_ACTIVITY_CODES]);
  });
});
