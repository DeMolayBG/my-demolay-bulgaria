/**
 * The 2026–27 calendar import (M2h.5). A system administrator runs it from their own machine:
 *
 *   node scripts/calendar-import/index.ts --file <schedule.csv> --report-dir <dir outside the repository> \
 *        [--year-start 2026-09-01 --year-end 2027-08-31] [--empty-chapter skip|national] [--status published|draft] \
 *        [--apply --actor-email <own e-mail> --confirm-project <ref> --confirm-production]
 *
 * Without --apply it is a dry run: it reads, resolves, writes the report and prints counts, and contacts nothing. The
 * schedule file stays outside the repository; the console shows counts, header names and paths only, never a cell.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { ImportAbort } from '../events-import/parse.ts';

import { readCategoryMap, type CategoryMap } from './categories.ts';
import { chapterResolver } from './chapters.ts';
import { createCalendarClient, projectRef, readServiceEnv, type CalendarClient } from './client.ts';
import { readSchedule } from './readCsv.ts';
import { assertOutsideRepo, toCsv, writeReport } from './report.ts';
import { buildRows, type BuildResult } from './rows.ts';
import type { CalendarRow, ChapterNames } from './types.ts';

export const BATCH_SIZE = 50;

export interface RunDeps {
  log: (line: string) => void;
  env: Record<string, string | undefined>;
  client?: CalendarClient;
  chapterNames?: ChapterNames;
  categories?: CategoryMap;
  repoRoot?: string;
}

export interface Applied {
  created: number;
  updated: number;
  unchanged: number;
  editedInApp: number;
  rejected: Array<{ line: number; key: string }>;
}

export interface RunResult {
  exitCode: number;
  summary: Record<string, unknown>;
  applied?: Applied;
}

const OPTIONS = {
  file: { type: 'string' },
  'report-dir': { type: 'string' },
  'year-start': { type: 'string', default: '2026-09-01' },
  'year-end': { type: 'string', default: '2027-08-31' },
  'empty-chapter': { type: 'string', default: 'skip' },
  status: { type: 'string', default: 'published' },
  apply: { type: 'boolean', default: false },
  'actor-email': { type: 'string' },
  'confirm-project': { type: 'string' },
  'confirm-production': { type: 'boolean', default: false },
} as const;

const ISO = /^\d{4}-\d{2}-\d{2}$/;

function readChapterNames(): ChapterNames {
  return JSON.parse(
    readFileSync(path.join(import.meta.dirname, 'chapter-names.json'), 'utf8'),
  ) as ChapterNames;
}

function countBy<T>(items: T[], key: (item: T) => string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const item of items) out[key(item)] = (out[key(item)] ?? 0) + 1;
  return out;
}

function reportFiles(built: BuildResult, summary: Record<string, unknown>): Record<string, string> {
  return {
    'summary.json': `${JSON.stringify(summary, null, 2)}\n`,
    'events.csv': toCsv(
      [
        'line',
        'date',
        'start',
        'end',
        'scope',
        'chapter_code',
        'category',
        'title_bg',
        'title_en',
        'placeholder',
        'key',
      ],
      built.rows.map((r: CalendarRow) => [
        r.line,
        r.date,
        r.startTime ?? '',
        r.endTime ?? '',
        r.scope,
        r.chapterCode ?? '',
        r.category,
        r.titleBg,
        r.titleEn,
        r.needsDetails ? 'yes' : '',
        r.key,
      ]),
    ),
    'unknown-chapters.txt':
      built.unknownChapters.map((u) => `${u.name}\tlines ${u.lines.join(', ')}`).join('\n') + '\n',
    'skipped.csv': toCsv(
      ['line', 'reason'],
      built.skipped.map((s) => [s.line, s.reason]),
    ),
    'uncategorised.csv': toCsv(
      ['line', 'match'],
      built.uncategorised.map((u) => [u.line, u.match]),
    ),
    'weekday-mismatch.csv': toCsv(
      ['line'],
      built.weekdayMismatch.map((l) => [l]),
    ),
    'duplicates.csv': toCsv(
      ['line', 'first_line'],
      built.duplicates.map((d) => [d.line, d.firstLine]),
    ),
  };
}

export async function run(argv: string[], deps: RunDeps): Promise<RunResult> {
  const { log } = deps;
  let values: ReturnType<typeof parseArgs<{ options: typeof OPTIONS }>>['values'];
  try {
    values = parseArgs({ args: argv, options: OPTIONS, strict: true }).values;
  } catch {
    throw new ImportAbort('The command line is not valid');
  }
  const missing = [values.file ? '' : '--file', values['report-dir'] ? '' : '--report-dir'].filter(
    Boolean,
  );
  if (missing.length > 0) throw new ImportAbort('Arguments are missing', missing);
  const yearStart = values['year-start'] as string;
  const yearEnd = values['year-end'] as string;
  if (!ISO.test(yearStart) || !ISO.test(yearEnd) || yearStart > yearEnd)
    throw new ImportAbort('--year-start and --year-end must be ISO dates in order');
  const emptyChapter = values['empty-chapter'];
  if (emptyChapter !== 'skip' && emptyChapter !== 'national')
    throw new ImportAbort('--empty-chapter is skip or national');
  const status = values.status;
  if (status !== 'published' && status !== 'draft')
    throw new ImportAbort('--status is published or draft');
  const apply = values.apply === true;
  if (apply) {
    const guards = [
      values['actor-email'] ? '' : '--actor-email',
      values['confirm-project'] ? '' : '--confirm-project',
      values['confirm-production'] ? '' : '--confirm-production',
    ].filter(Boolean);
    if (guards.length > 0) throw new ImportAbort('--apply needs every guard', guards);
  }
  const reportDir = assertOutsideRepo(values['report-dir'] as string, deps.repoRoot);

  const file = readSchedule(readFileSync(values.file as string, 'utf8'));
  if (file.unknownHeaders.length > 0) log(`Ignored headers: ${file.unknownHeaders.join(', ')}`);
  const built = buildRows(
    file.records,
    chapterResolver(deps.chapterNames ?? readChapterNames()),
    deps.categories ?? readCategoryMap(),
    { yearStart, yearEnd, emptyChapter, status },
  );

  const summary: Record<string, unknown> = {
    rows: file.records.length,
    valid: built.rows.length,
    outOfSeason: built.outOfSeason,
    skipped: built.skipped.length,
    unknownChapterNames: built.unknownChapters.length,
    byScope: countBy(built.rows, (r) => r.scope),
    byChapter: countBy(built.rows, (r) => r.chapterCode ?? 'national'),
    byCategory: countBy(built.rows, (r) => r.category),
    uncategorised: built.uncategorised.length,
    wholeDay: built.wholeDay,
    withTime: built.withTime,
    placeholders: built.placeholders,
    weekdayMismatches: built.weekdayMismatch.length,
    duplicates: built.duplicates.length,
    truncatedTitles: built.truncated.length,
    wouldCreate: null,
    wouldUpdate: null,
    unchanged: null,
  };

  log(
    `Schedule: ${file.records.length} rows, ${built.rows.length} valid, ${built.skipped.length} skipped (${built.outOfSeason} out of season).`,
  );
  log(
    `Unknown chapter names: ${built.unknownChapters.length}. Uncategorised: ${built.uncategorised.length}. Duplicates: ${built.duplicates.length}.`,
  );
  log(
    `Whole day: ${built.wholeDay}. With a time: ${built.withTime}. Placeholders: ${built.placeholders}. Weekday mismatches: ${built.weekdayMismatch.length}.`,
  );

  if (!apply) {
    writeReport(reportDir, reportFiles(built, summary));
    log(`Report written to ${reportDir}.`);
    log('Dry run: no network call was made and nothing was written to a database.');
    return { exitCode: 0, summary };
  }

  const env = readServiceEnv(deps.env);
  if (projectRef(env.url) !== values['confirm-project']) {
    throw new ImportAbort(
      '--confirm-project does not match the project in SUPABASE_URL: nothing was written',
    );
  }
  const client = deps.client ?? createCalendarClient(env);
  const actor = await client.resolveActor(values['actor-email'] as string);
  const applied: Applied = { created: 0, updated: 0, unchanged: 0, editedInApp: 0, rejected: [] };
  for (let i = 0; i < built.rows.length; i += BATCH_SIZE) {
    const result = (await client.rpc('service_calendar_import', {
      p_actor: actor,
      p_rows: built.rows.slice(i, i + BATCH_SIZE),
    })) as Partial<Applied> | null;
    applied.created += result?.created ?? 0;
    applied.updated += result?.updated ?? 0;
    applied.unchanged += result?.unchanged ?? 0;
    applied.editedInApp += result?.editedInApp ?? 0;
    applied.rejected.push(...(result?.rejected ?? []));
  }
  summary.wouldCreate = applied.created;
  summary.wouldUpdate = applied.updated;
  summary.unchanged = applied.unchanged;
  summary.applied = applied;
  writeReport(reportDir, reportFiles(built, summary));
  log(
    `Applied: ${applied.created} created, ${applied.updated} updated, ${applied.unchanged} unchanged, ` +
      `${applied.editedInApp} edited in the app (left alone), ${applied.rejected.length} rejected.`,
  );
  for (const r of applied.rejected) log(`  line ${r.line}: ${r.key}`);
  log(`Report written to ${reportDir}.`);
  return { exitCode: applied.rejected.length === 0 ? 0 : 1, summary, applied };
}

export async function main(argv: string[]): Promise<number> {
  try {
    return (await run(argv, { log: (line) => console.log(line), env: process.env })).exitCode;
  } catch (error) {
    if (error instanceof ImportAbort) {
      console.error(`Aborted: ${error.message}`);
      for (const detail of error.details) console.error(`  ${detail}`);
      return 1;
    }
    console.error(`Failed: ${(error as Error).name}`);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2));
}
