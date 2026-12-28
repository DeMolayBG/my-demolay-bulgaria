import { createHash } from 'node:crypto';

import { categorize, type CategoryMap } from './categories.ts';
import type { ChapterMatch } from './chapters.ts';
import { extractTime, parseDate, parseWeekday, weekdayOf } from './dates.ts';
import type { CalendarRow, ScheduleRecord } from './types.ts';

export const TITLE_MAX = 160;
const MARKER = /\[\s*за\s+попълване\s*\]/giu;
const CYRILLIC = /[\u0400-\u04FF]/u;

export interface BuildOptions {
  yearStart: string;
  yearEnd: string;
  emptyChapter: 'skip' | 'national';
  status: 'published' | 'draft';
}

/** What the report lists, by line number and reason only. */
export interface BuildResult {
  rows: CalendarRow[];
  skipped: Array<{ line: number; reason: string }>;
  unknownChapters: Array<{ name: string; lines: number[] }>;
  uncategorised: Array<{ line: number; match: 'none' | 'ambiguous' }>;
  weekdayMismatch: number[];
  duplicates: Array<{ line: number; firstLine: number }>;
  truncated: number[];
  outOfSeason: number;
  wholeDay: number;
  withTime: number;
  placeholders: number;
}

const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');
const normalizeTitle = (text: string) => text.toLowerCase().replace(/\s+/g, ' ').trim();

/** `sha256(date | chapter code or 'national' | normalised title)`, first 32 hex (rule 7). */
export function importKey(date: string, chapter: string, title: string): string {
  return sha256(`${date}|${chapter}|${normalizeTitle(title)}`).slice(0, 32);
}

/** Bulgarian and English titles by script; both when the cell holds `bg / en`. */
function splitTitle(text: string): { bg: string; en: string } {
  const parts = text
    .split(' / ')
    .map((p) => p.trim())
    .filter(Boolean);
  const bg = parts.filter((p) => CYRILLIC.test(p)).join(' / ');
  const en = parts.filter((p) => !CYRILLIC.test(p)).join(' / ');
  return { bg, en };
}

export function buildRows(
  records: ScheduleRecord[],
  resolve: (cell: string) => ChapterMatch,
  categories: CategoryMap,
  options: BuildOptions,
): BuildResult {
  const result: BuildResult = {
    rows: [],
    skipped: [],
    unknownChapters: [],
    uncategorised: [],
    weekdayMismatch: [],
    duplicates: [],
    truncated: [],
    outOfSeason: 0,
    wholeDay: 0,
    withTime: 0,
    placeholders: 0,
  };
  const unknown = new Map<string, number[]>();
  const seen = new Map<string, number>();

  for (const rec of records) {
    const skip = (reason: string) => result.skipped.push({ line: rec.line, reason });
    if (rec.date === '') {
      skip('date_missing');
      continue;
    }
    const date = parseDate(rec.date);
    if (!date) {
      skip('date_unreadable');
      continue;
    }
    if (date < options.yearStart || date > options.yearEnd) {
      result.outOfSeason += 1;
      skip('out_of_season');
      continue;
    }
    const weekday = parseWeekday(rec.day);
    if (rec.day !== '' && weekday !== weekdayOf(date)) result.weekdayMismatch.push(rec.line);

    let match = resolve(rec.chapter);
    if (match.kind === 'empty') {
      if (options.emptyChapter === 'national') match = { kind: 'national' };
      else {
        skip('chapter_empty');
        continue;
      }
    }
    if (match.kind === 'unknown') {
      const lines = unknown.get(rec.chapter) ?? [];
      lines.push(rec.line);
      unknown.set(rec.chapter, lines);
      skip('chapter_unknown');
      continue;
    }
    if (rec.event === '') {
      skip('title_missing');
      continue;
    }

    const titles = splitTitle(rec.event);
    if (titles.bg.length > TITLE_MAX || titles.en.length > TITLE_MAX)
      result.truncated.push(rec.line);
    const titleBg = titles.bg.slice(0, TITLE_MAX);
    const titleEn = titles.en.slice(0, TITLE_MAX);

    const needsDetails = MARKER.test(rec.notes);
    MARKER.lastIndex = 0;
    const notes = rec.notes.replace(MARKER, ' ').replace(/\s+/g, ' ').trim();
    const time = extractTime(notes);
    const description = time ? '' : notes;

    const category = categorize(rec.event, categories);

    const chapterKey = match.kind === 'chapter' ? match.code : 'national';
    const key = importKey(date, chapterKey, rec.event);
    const first = seen.get(key);
    if (first !== undefined) {
      result.duplicates.push({ line: rec.line, firstLine: first });
      continue;
    }
    seen.set(key, rec.line);
    if (needsDetails) result.placeholders += 1;
    if (time) result.withTime += 1;
    else result.wholeDay += 1;
    if (category.match !== 'one')
      result.uncategorised.push({ line: rec.line, match: category.match });

    const content = {
      scope: match.kind === 'chapter' ? ('chapter' as const) : ('national' as const),
      ...(match.kind === 'chapter' ? { chapterCode: match.code } : {}),
      category: category.category,
      titleBg,
      titleEn,
      descriptionBg: CYRILLIC.test(description) ? description : '',
      descriptionEn: CYRILLIC.test(description) ? '' : description,
      date,
      ...(time ? { startTime: time.start, ...(time.end ? { endTime: time.end } : {}) } : {}),
      status: options.status,
    };
    result.rows.push({
      line: rec.line,
      key,
      // the marker is not part of the hash: a rerun never resets a placeholder that was filled
      sourceHash: sha256(JSON.stringify(content)),
      ...content,
      needsDetails,
    });
  }
  result.unknownChapters = [...unknown].map(([name, lines]) => ({ name, lines }));
  return result;
}
