import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { OFFICES } from './offices';

const migrationFile = (name: string) =>
  readFileSync(path.resolve(import.meta.dirname, '../../../../supabase/migrations', name), 'utf8');
const migration = migrationFile('20260101940010_governance_tables.sql');
/** Owner, 2026-12-28: the MC and the Chairman record every chapter office. */
const recorders = migrationFile('20260101940090_governance_recorders_widen.sql');

/** The recorders set by `20260101940090`, between its `offices-recorders` markers. */
function sqlRecorders() {
  const block =
    recorders.split('-- offices-recorders:begin')[1]?.split('-- offices-recorders:end')[0] ?? '';
  return new Map(
    [...block.matchAll(/\('(\w+)', array\[([^\]]*)\]\)/g)].map((m) => [
      m[1]!,
      m[2]!.split(',').map((s) => s.trim().slice(1, -1)),
    ]),
  );
}

/** The rows between `-- offices:begin` and `-- offices:end`, parsed. */
function sqlCatalogue() {
  const block = migration.split('-- offices:begin')[1]?.split('-- offices:end')[0] ?? '';
  const rows = [
    ...block.matchAll(
      /\('(\w+)', (null|\d+), '(\w+)', (null|'\w+'), array\[([^\]]*)\], (true|false), '(\w+)', (\d+)\)/g,
    ),
  ];
  const widened = sqlRecorders();
  return rows.map((m) => ({
    code: m[1],
    stationNo: m[2] === 'null' ? null : Number(m[2]),
    level: m[3],
    grantsRole: m[4] === 'null' ? null : m[4]!.slice(1, -1),
    recordedBy:
      (m[3] === 'chapter' ? widened.get(m[1]!) : undefined) ??
      m[5]!.split(',').map((s) => s.trim().slice(1, -1)),
    elected: m[6] === 'true',
    ageRule: m[7],
    sortOrder: Number(m[8]),
  }));
}

describe('office catalogue: TypeScript and SQL hold the same literal list', () => {
  it('widens every chapter office to the five chapter recorders', () => {
    const widened = sqlRecorders();
    expect(widened.size).toBe(23);
    for (const [, by] of widened)
      expect(by).toEqual(expect.arrayContaining(['mc', 'chairman', 'scribe', 'sc', 'jc']));
  });

  it('matches row for row', () => {
    const sql = sqlCatalogue();
    expect(sql).toHaveLength(25);
    expect(
      OFFICES.map((o) => ({
        code: o.code,
        stationNo: o.stationNo,
        level: o.level,
        grantsRole: o.grantsRole,
        recordedBy: [...o.recordedBy],
        elected: o.elected,
        ageRule: o.ageRule,
        sortOrder: o.sortOrder,
      })),
    ).toEqual(sql);
  });
});
