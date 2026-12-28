import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { OFFICES } from './offices';

const migration = readFileSync(
  path.resolve(
    import.meta.dirname,
    '../../../../supabase/migrations/20260101940010_governance_tables.sql',
  ),
  'utf8',
);

/** The rows between `-- offices:begin` and `-- offices:end`, parsed. */
function sqlCatalogue() {
  const block = migration.split('-- offices:begin')[1]?.split('-- offices:end')[0] ?? '';
  const rows = [
    ...block.matchAll(
      /\('(\w+)', (null|\d+), '(\w+)', (null|'\w+'), array\[([^\]]*)\], (true|false), '(\w+)', (\d+)\)/g,
    ),
  ];
  return rows.map((m) => ({
    code: m[1],
    stationNo: m[2] === 'null' ? null : Number(m[2]),
    level: m[3],
    grantsRole: m[4] === 'null' ? null : m[4]!.slice(1, -1),
    recordedBy: m[5]!.split(',').map((s) => s.trim().slice(1, -1)),
    elected: m[6] === 'true',
    ageRule: m[7],
    sortOrder: Number(m[8]),
  }));
}

describe('office catalogue: TypeScript and SQL hold the same literal list', () => {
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
