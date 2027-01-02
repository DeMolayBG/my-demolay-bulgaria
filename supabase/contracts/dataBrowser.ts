import { z } from 'zod';

import { DATA_TABLE_COLUMNS, DATA_TABLES, type DataTable } from '@/domain';

/**
 * The read-only data screen (owner 2027-01-02, written against `20260101986410_data_browser.sql`).
 * Every row must carry exactly the keys of its table in `DATA_TABLE_COLUMNS`, so a column added in SQL
 * without the app's list (a secret, say) fails the shape check and the adapter.
 */
const cell = z.union([z.string(), z.number(), z.boolean(), z.null()]);
const row = z.record(z.string(), cell);
const count = z.number().int().nonnegative();

function exactKeys(
  value: { table: DataTable; rows: Record<string, unknown>[] },
  ctx: z.RefinementCtx,
): void {
  const expected = DATA_TABLE_COLUMNS[value.table].map((c) => c.key).sort();
  value.rows.forEach((r, index) => {
    const keys = Object.keys(r).sort();
    if (keys.length !== expected.length || keys.some((k, i) => k !== expected[i])) {
      ctx.addIssue({
        code: 'custom',
        path: ['rows', index],
        message: `row keys ${keys.join(',')} differ from ${expected.join(',')}`,
      });
    }
  });
}

export const dataBrowsePageSchema = z
  .strictObject({
    table: z.enum(DATA_TABLES),
    page: z.number().int().positive(),
    pageSize: z.number().int().positive(),
    total: count,
    minorRows: count,
    rows: z.array(row),
  })
  .superRefine(exactKeys);

export const dataExportSchema = z
  .strictObject({
    table: z.enum(DATA_TABLES),
    total: count,
    truncated: z.boolean(),
    minorRows: count,
    rows: z.array(row),
  })
  .superRefine(exactKeys);
