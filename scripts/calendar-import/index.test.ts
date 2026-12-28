import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ImportAbort } from '../events-import/parse.ts';

import type { CalendarClient } from './client.ts';
import { main, run, type RunDeps } from './index.ts';
import type { CalendarRow, ChapterNames } from './types.ts';

const FIXTURES = path.join(import.meta.dirname, 'fixtures');
const CSV = path.join(FIXTURES, 'schedule.csv');
const names = JSON.parse(
  readFileSync(path.join(FIXTURES, 'chapter-names.json'), 'utf8'),
) as ChapterNames;
const tmp: string[] = [];
const reportDir = () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'calendar-import-'));
  tmp.push(dir);
  return path.join(dir, 'report');
};

/** Every cell value of the fixture that must never reach a log line. */
const SECRET_CELLS = [
  'Измислена',
  'Заседание',
  'Поход',
  'Непозната',
  'Примерна',
  'Встъпване',
  'семинар',
  'ПОПЪЛВАНЕ',
  '18:30',
];

/** An in-memory service_calendar_import: create, unchanged on the same hash, update on a changed one. */
function fakeClient(): CalendarClient & { calls: number; store: Map<string, string> } {
  const store = new Map<string, string>();
  const client = {
    calls: 0,
    store,
    async rpc(_fn: string, args: Record<string, unknown>) {
      client.calls += 1;
      const out = { created: 0, updated: 0, unchanged: 0, editedInApp: 0, rejected: [] };
      for (const row of args.p_rows as CalendarRow[]) {
        const had = store.get(row.key);
        if (had === undefined) out.created += 1;
        else if (had === row.sourceHash) out.unchanged += 1;
        else out.updated += 1;
        store.set(row.key, row.sourceHash);
      }
      return out;
    },
    async upload() {},
    async resolveActor() {
      return '11111111-1111-4111-8111-111111111111';
    },
  };
  return client;
}

let lines: string[];
let deps: RunDeps;
beforeEach(() => {
  lines = [];
  deps = { log: (l) => lines.push(l), env: {}, chapterNames: names };
  vi.stubGlobal('fetch', () => {
    throw new Error('network call in a test');
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  for (const d of tmp.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('calendar import, dry run', () => {
  it('resolves the fixture and writes the report outside the repository, mode 0600, with no network call', async () => {
    const dir = reportDir();
    const result = await run(['--file', CSV, '--report-dir', dir], deps);
    expect(result.exitCode).toBe(0);
    expect(result.summary).toMatchObject({
      rows: 13,
      valid: 6,
      skipped: 6,
      outOfSeason: 1,
      unknownChapterNames: 2,
      duplicates: 1,
      wholeDay: 5,
      withTime: 1,
      placeholders: 1,
      weekdayMismatches: 2,
      uncategorised: 1,
      byScope: { chapter: 5, national: 1 },
      byCategory: { meeting: 2, sports: 1, ceremony: 1, education: 1, fundraiser: 1 },
    });
    for (const name of [
      'summary.json',
      'events.csv',
      'unknown-chapters.txt',
      'skipped.csv',
      'uncategorised.csv',
      'weekday-mismatch.csv',
      'duplicates.csv',
    ]) {
      expect(statSync(path.join(dir, name)).mode & 0o777).toBe(0o600);
    }
    const unknown = readFileSync(path.join(dir, 'unknown-chapters.txt'), 'utf8');
    expect(unknown).toContain('Непозната обител\tlines 7');
    expect(unknown).toContain('Примерна обителл\tlines 8');
    expect(readFileSync(path.join(dir, 'skipped.csv'), 'utf8')).toContain('9,chapter_empty');
    expect(readFileSync(path.join(dir, 'duplicates.csv'), 'utf8')).toContain('12,2');
    expect(readFileSync(path.join(dir, 'weekday-mismatch.csv'), 'utf8')).toBe('line\n4\n5\n');
    const events = readFileSync(path.join(dir, 'events.csv'), 'utf8');
    expect(events).toContain('Installation of officers');
    expect(events).not.toContain('ПОПЪЛВАНЕ');
    expect(lines.join('\n')).toContain('Dry run: no network call');
  });

  it('turns an empty chapter into a national event when asked', async () => {
    const result = await run(
      ['--file', CSV, '--report-dir', reportDir(), '--empty-chapter', 'national'],
      deps,
    );
    expect(result.summary).toMatchObject({ valid: 7, byScope: { chapter: 5, national: 2 } });
  });

  it('refuses a report directory inside the repository', async () => {
    await expect(
      run(['--file', CSV, '--report-dir', path.join(import.meta.dirname, 'out')], deps),
    ).rejects.toBeInstanceOf(ImportAbort);
  });

  it('prints no cell value of the file, on the console or stdout', async () => {
    const out: string[] = [];
    const spies = [
      vi.spyOn(console, 'log').mockImplementation((...a) => void out.push(a.join(' '))),
      vi.spyOn(console, 'error').mockImplementation((...a) => void out.push(a.join(' '))),
      vi.spyOn(console, 'warn').mockImplementation((...a) => void out.push(a.join(' '))),
      vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
        out.push(String(chunk));
        return true;
      }),
    ];
    try {
      await main(['--file', CSV, '--report-dir', reportDir()]);
      await main(['--file', path.join(FIXTURES, 'missing.csv'), '--report-dir', reportDir()]);
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
    const text = out.join('\n');
    expect(text).toContain('Schedule: 13 rows');
    for (const value of SECRET_CELLS) expect(text).not.toContain(value);
  });
});

describe('calendar import, apply', () => {
  const applyArgs = (dir: string) => [
    '--file',
    CSV,
    '--report-dir',
    dir,
    '--apply',
    '--actor-email',
    'admin@example.org',
    '--confirm-project',
    'abcd',
    '--confirm-production',
  ];
  const env = { SUPABASE_URL: 'https://abcd.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'test-key' };

  it('needs every guard', async () => {
    await expect(
      run(['--file', CSV, '--report-dir', reportDir(), '--apply'], deps),
    ).rejects.toThrow('--apply needs every guard');
    await expect(
      run(applyArgs(reportDir()), {
        ...deps,
        env: { ...env, SUPABASE_URL: 'https://other.supabase.co' },
        client: fakeClient(),
      }),
    ).rejects.toThrow('--confirm-project does not match');
  });

  it('is safe to run twice: the second run changes nothing', async () => {
    const client = fakeClient();
    const first = await run(applyArgs(reportDir()), { ...deps, env, client });
    expect(first.applied).toMatchObject({ created: 6, updated: 0, unchanged: 0 });
    const second = await run(applyArgs(reportDir()), { ...deps, env, client });
    expect(second.applied).toMatchObject({ created: 0, updated: 0, unchanged: 6 });
    expect(client.calls).toBe(2);
  });
});
