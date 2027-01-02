import type { TFunction } from 'i18next';

import {
  DATA_TABLE_COLUMNS,
  DATA_TABLE_FILTERS,
  DATA_TABLES,
  type DataBrowseQuery,
  type DataCell,
  type DataColumn,
  type DataRow,
  type DataTable,
} from '@/domain';
import { formatDate, formatDateTime, formatNumber, type Locale } from '@/i18n/public';

/** The screen's state, kept in the URL: `table`, `q`, `chapter`, `status`, `page`. */
export interface DataUrlState {
  table: DataTable;
  q: string;
  chapter: string;
  status: string;
  page: number;
}

export const DEFAULT_TABLE: DataTable = 'people';

export function parseDataState(params: URLSearchParams): DataUrlState {
  const rawTable = params.get('table') ?? '';
  const table = (DATA_TABLES as readonly string[]).includes(rawTable)
    ? (rawTable as DataTable)
    : DEFAULT_TABLE;
  const filters = DATA_TABLE_FILTERS[table];
  const status = params.get('status') ?? '';
  const page = Number.parseInt(params.get('page') ?? '1', 10);
  return {
    table,
    q: params.get('q') ?? '',
    chapter: filters.chapter ? (params.get('chapter') ?? '') : '',
    status: filters.statusValues.includes(status) ? status : '',
    page: Number.isFinite(page) && page > 0 ? page : 1,
  };
}

export function serializeDataState(state: DataUrlState): URLSearchParams {
  const out = new URLSearchParams();
  if (state.table !== DEFAULT_TABLE) out.set('table', state.table);
  if (state.q) out.set('q', state.q);
  if (state.chapter) out.set('chapter', state.chapter);
  if (state.status) out.set('status', state.status);
  if (state.page > 1) out.set('page', String(state.page));
  return out;
}

export function toDataQuery(state: DataUrlState): DataBrowseQuery {
  const query: DataBrowseQuery = {};
  const search = state.q.trim();
  if (search) query.search = search;
  if (state.chapter) query.chapterId = state.chapter;
  if (state.status) query.status = state.status;
  return query;
}

export interface CellContext {
  t: TFunction;
  lang: Locale;
  chapterName: (id: string) => string | null;
}

/** A code shown with its label when the screen knows it, otherwise as stored. */
function codeLabel(value: string, t: TFunction): string {
  return t(`dataBrowser.values.${value}`, { defaultValue: value });
}

/** The text of a cell, for the table and the CSV alike. */
export function cellText(value: DataCell, column: DataColumn, ctx: CellContext): string {
  if (value === null || value === '') return '';
  switch (column.kind) {
    case 'bool':
      return ctx.t(value ? 'dataBrowser.yes' : 'dataBrowser.no');
    case 'money':
      return typeof value === 'number'
        ? formatNumber(value / 100, ctx.lang, {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })
        : String(value);
    case 'date':
      return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
        ? formatDate(value, ctx.lang)
        : String(value);
    case 'dateTime':
      return typeof value === 'string' ? formatDateTime(value, ctx.lang) : String(value);
    case 'chapter':
      return typeof value === 'string' ? (ctx.chapterName(value) ?? value) : String(value);
    case 'code':
      return typeof value === 'string' ? codeLabel(value, ctx.t) : String(value);
    default:
      return String(value);
  }
}

/** The text of one column of a row; an unnamed donor reads "not named by choice". */
export function rowCellText(row: DataRow, column: DataColumn, ctx: CellContext): string {
  const value = row[column.key] ?? null;
  if (column.key === 'donorName' && value === null && row.named === false) {
    return ctx.t('dataBrowser.unnamed');
  }
  return cellText(value, column, ctx);
}

/** A row id for the table: the `id` or `userId` column. */
export function rowId(row: DataRow, index: number): string {
  const id = row.id ?? row.userId;
  return typeof id === 'string' ? id : String(index);
}

/** The CSV rows: a header of translated column names, then each row's texts. */
export function buildDataCsvRows(table: DataTable, rows: DataRow[], ctx: CellContext): string[][] {
  const columns = DATA_TABLE_COLUMNS[table];
  return [
    columns.map((c) => ctx.t(`dataBrowser.columns.${c.key}`)),
    ...rows.map((row) => columns.map((c) => rowCellText(row, c, ctx))),
  ];
}

export function dataCsvFilename(table: DataTable, dateKey: string): string {
  return `demolay-${table}-${dateKey}.csv`;
}
