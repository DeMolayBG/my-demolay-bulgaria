import { describe, expect, it } from 'vitest';

import { dataBrowsePageSchema, dataExportSchema } from '@db/contracts/dataBrowser';
import { ConflictError, ForbiddenError } from '@/data/errors';

import { createFakeSupabase, fail } from '../testing/fakeClient';
import { createSupabaseDataBrowserRepository } from './dataBrowserRepository';

const chapterRow = {
  id: 'c1',
  slug: 'sofia',
  nameBg: 'София',
  nameEn: 'Sofia',
  cityBg: 'София',
  cityEn: 'Sofia',
  kind: 'chapter',
  status: 'active',
  foundedAt: null,
  isFictional: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};
const page = {
  table: 'chapters',
  page: 2,
  pageSize: 25,
  total: 26,
  minorRows: 0,
  rows: [chapterRow],
};

describe('dataBrowser (Supabase)', () => {
  it('browse sends the table, only the filled filter keys and the page', async () => {
    const fake = createFakeSupabase({ rpc: { data_browse: page } });
    const result = await createSupabaseDataBrowserRepository(fake.deps).browse(
      'chapters',
      { search: '  sof ', status: 'active', chapterId: '' },
      2,
    );
    expect(fake.rpcCalls('data_browse')[0]?.args).toEqual({
      p_table: 'chapters',
      p_query: { search: 'sof', status: 'active' },
      p_page: 2,
    });
    expect(result.rows[0]?.nameBg).toBe('София');
  });

  it('export sends the minors confirmation', async () => {
    const fake = createFakeSupabase({
      rpc: {
        data_browse_export: {
          table: 'chapters',
          total: 1,
          truncated: false,
          minorRows: 0,
          rows: [chapterRow],
        },
      },
    });
    await createSupabaseDataBrowserRepository(fake.deps).exportRows(
      'chapters',
      {},
      { confirmMinors: true },
    );
    expect(fake.rpcCalls('data_browse_export')[0]?.args).toEqual({
      p_table: 'chapters',
      p_query: {},
      p_confirm_minors: true,
    });
  });

  it('maps a refusal and the minors conflict to typed errors', async () => {
    const fake = createFakeSupabase({
      rpc: {
        data_browse: () =>
          fail({
            code: 'PT403',
            message: 'dataBrowserDb.errors.forbidden',
            details: null,
            hint: 'permission_denied',
          }),
        data_browse_export: () =>
          fail({
            code: 'PT409',
            message: 'dataBrowserDb.errors.minorsConfirm',
            details: null,
            hint: null,
          }),
      },
    });
    const repo = createSupabaseDataBrowserRepository(fake.deps);
    await expect(repo.browse('people', {}, 1)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(repo.exportRows('people', {}, { confirmMinors: false })).rejects.toBeInstanceOf(
      ConflictError,
    );
  });

  it('the contract refuses a row with a column outside the list (a secret, say)', () => {
    expect(dataBrowsePageSchema.safeParse(page).success).toBe(true);
    const leaked = { ...page, rows: [{ ...chapterRow, tokenHash: 'x' }] };
    expect(dataBrowsePageSchema.safeParse(leaked).success).toBe(false);
    const missing = { ...page, rows: [{ ...chapterRow, slug: undefined }] };
    expect(dataBrowsePageSchema.safeParse(JSON.parse(JSON.stringify(missing))).success).toBe(false);
    expect(
      dataExportSchema.safeParse({
        table: 'chapters',
        total: 0,
        truncated: false,
        minorRows: 0,
        rows: [],
      }).success,
    ).toBe(true);
  });
});
