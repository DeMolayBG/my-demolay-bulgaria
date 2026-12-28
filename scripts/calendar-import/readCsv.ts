import { detectDelimiter, parseCsv } from '../../apps/member/src/domain/rules/csvRead.ts';
import { ImportAbort } from '../events-import/parse.ts';

import type { ScheduleRecord } from './types.ts';

/** The five required headers, matched case- and space-insensitively. */
export const HEADERS = {
  date: 'дата',
  day: 'ден',
  chapter: 'обител',
  event: 'събитие',
  notes: 'бележки',
} as const;
type Field = keyof typeof HEADERS;

const normalizeHeader = (text: string) => text.replace(/\s+/g, ' ').trim().toLowerCase();

export interface ScheduleFile {
  records: ScheduleRecord[];
  /** Extra headers, ignored (header names only, safe to print). */
  unknownHeaders: string[];
}

/**
 * Reads the schedule CSV (UTF-8, with or without BOM, `;` or `,`). A missing or duplicated required header aborts before
 * anything else, naming headers only. Blank records are skipped.
 */
export function readSchedule(text: string): ScheduleFile {
  const body = text.replace(/^\uFEFF/, '');
  const [header, ...rows] = parseCsv(body, detectDelimiter(body));
  if (!header) throw new ImportAbort('The file is empty');
  const names = header.fields.map(normalizeHeader);
  const index = {} as Record<Field, number>;
  const missing: string[] = [];
  const duplicated: string[] = [];
  for (const [field, name] of Object.entries(HEADERS) as [Field, string][]) {
    const hits = names.flatMap((n, i) => (n === name ? [i] : []));
    if (hits.length === 0) missing.push(name);
    else if (hits.length > 1) duplicated.push(name);
    else index[field] = hits[0] as number;
  }
  if (missing.length > 0 || duplicated.length > 0) {
    throw new ImportAbort('The headers are not usable', [
      ...missing.map((n) => `missing: ${n}`),
      ...duplicated.map((n) => `duplicated: ${n}`),
    ]);
  }
  const known = new Set<string>(Object.values(HEADERS));
  const unknownHeaders = names.filter((n) => n !== '' && !known.has(n));
  const cell = (fields: string[], field: Field) => (fields[index[field]] ?? '').trim();
  const records = rows
    .filter((r) => r.fields.some((f) => f.trim() !== ''))
    .map((r) => ({
      line: r.line,
      date: cell(r.fields, 'date'),
      day: cell(r.fields, 'day'),
      chapter: cell(r.fields, 'chapter'),
      event: cell(r.fields, 'event'),
      notes: cell(r.fields, 'notes'),
    }));
  return { records, unknownHeaders };
}
