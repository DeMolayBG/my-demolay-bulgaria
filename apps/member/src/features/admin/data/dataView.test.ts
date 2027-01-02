import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';

import { toCsv } from '@/domain/rules/csvWrite';

import {
  buildDataCsvRows,
  cellText,
  parseDataState,
  rowCellText,
  serializeDataState,
  toDataQuery,
  type CellContext,
} from './dataView';

const t = ((key: string, options?: { defaultValue?: string }) =>
  options?.defaultValue ?? key) as unknown as TFunction;
const ctx: CellContext = { t, lang: 'en', chapterName: (id) => (id === 'c1' ? 'Sofia' : null) };

describe('data screen view helpers', () => {
  it('parses the URL, drops unknown tables, statuses and a chapter where there is none', () => {
    expect(parseDataState(new URLSearchParams('table=nope&status=x&page=0'))).toEqual({
      table: 'people',
      q: '',
      chapter: '',
      status: '',
      page: 1,
    });
    const state = parseDataState(
      new URLSearchParams('table=donations&chapter=c1&status=monthly&q=ana&page=3'),
    );
    expect(state).toEqual({
      table: 'donations',
      q: 'ana',
      chapter: '',
      status: 'monthly',
      page: 3,
    });
    expect(serializeDataState(state).toString()).toBe(
      'table=donations&q=ana&status=monthly&page=3',
    );
    expect(toDataQuery({ ...state, q: '  ' })).toEqual({ status: 'monthly' });
  });

  it('formats cells by kind', () => {
    expect(cellText(1234, { key: 'amountCents', kind: 'money' }, ctx)).toBe('12.34');
    expect(cellText(true, { key: 'pinned', kind: 'bool' }, ctx)).toBe('dataBrowser.yes');
    expect(cellText('c1', { key: 'chapterId', kind: 'chapter' }, ctx)).toBe('Sofia');
    expect(cellText('c9', { key: 'chapterId', kind: 'chapter' }, ctx)).toBe('c9');
    expect(cellText(null, { key: 'email', kind: 'text' }, ctx)).toBe('');
    expect(
      rowCellText({ donorName: null, named: false }, { key: 'donorName', kind: 'text' }, ctx),
    ).toBe('dataBrowser.unnamed');
  });

  it('builds a formula-safe CSV with a header row', () => {
    const rows = buildDataCsvRows(
      'chapters',
      [
        {
          id: 'c1',
          slug: '=cmd',
          nameBg: 'София',
          nameEn: 'Sofia',
          cityBg: null,
          cityEn: null,
          kind: 'chapter',
          status: 'active',
          foundedAt: null,
          isFictional: false,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      ctx,
    );
    expect(rows[0]?.[0]).toBe('dataBrowser.columns.nameBg');
    expect(toCsv(rows)).toContain("'=cmd");
  });
});
