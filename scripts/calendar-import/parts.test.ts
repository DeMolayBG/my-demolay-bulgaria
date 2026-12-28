import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { ImportAbort } from '../events-import/parse.ts';

import { categorize } from './categories.ts';
import { chapterResolver, normalizeChapter } from './chapters.ts';
import { extractTime, parseDate, parseWeekday, weekdayOf } from './dates.ts';
import { readSchedule } from './readCsv.ts';
import { assertOutsideRepo, REPO_ROOT, safeCell } from './report.ts';
import { importKey } from './rows.ts';
import type { ChapterNames } from './types.ts';

const names = JSON.parse(
  readFileSync(path.join(import.meta.dirname, 'fixtures/chapter-names.json'), 'utf8'),
) as ChapterNames;

describe('readSchedule', () => {
  it('matches the five headers case- and space-insensitively, with a BOM and either separator', () => {
    const file = readSchedule(
      '\uFEFF ДАТА , ден,Обител,Събитие,  Бележки ,Extra\n15.09.2026,вт,А,Б,В,x\n\n',
    );
    expect(file.records).toEqual([
      { line: 2, date: '15.09.2026', day: 'вт', chapter: 'А', event: 'Б', notes: 'В' },
    ]);
    expect(file.unknownHeaders).toEqual(['extra']);
    expect(readSchedule('Дата;Ден;Обител;Събитие;Бележки\n1;2;3;4;5').records).toHaveLength(1);
  });

  it('aborts on a missing or duplicated header, naming headers only', () => {
    expect(() => readSchedule('Дата,Ден,Обител,Събитие\n1,2,3,4')).toThrow(ImportAbort);
    try {
      readSchedule('Дата,Дата,Ден,Обител,Събитие,Бележки\nтайна,2,3,4,5,6');
    } catch (error) {
      expect((error as ImportAbort).details).toEqual(['duplicated: дата']);
      expect(JSON.stringify((error as ImportAbort).details)).not.toContain('тайна');
    }
  });
});

describe('dates', () => {
  it('reads ISO, DD.MM.YYYY, DD/MM/YYYY and Excel serials; refuses impossible dates', () => {
    expect(parseDate('2026-09-15')).toBe('2026-09-15');
    expect(parseDate('15.09.2026 г.')).toBe('2026-09-15');
    expect(parseDate('5/9/2026')).toBe('2026-09-05');
    expect(parseDate('46290')).toBe('2026-09-25');
    expect(parseDate('31.02.2027')).toBeNull();
    expect(parseDate('утре')).toBeNull();
  });

  it('cross-checks the weekday', () => {
    expect(weekdayOf('2026-09-15')).toBe(1);
    expect(parseWeekday('Вторник')).toBe(1);
    expect(parseWeekday('нд.')).toBe(6);
    expect(parseWeekday('празник')).toBeNull();
  });

  it('finds a time or a range in the notes, never a date', () => {
    expect(extractTime('Начало 18:30')).toEqual({ start: '18:30' });
    expect(extractTime('от 9.00 ч.')).toEqual({ start: '09:00' });
    expect(extractTime('18:30–20:00')).toEqual({ start: '18:30', end: '20:00' });
    expect(extractTime('на 15.09.2026')).toBeNull();
    expect(extractTime('без час')).toBeNull();
  });
});

describe('chapter resolution', () => {
  const resolve = chapterResolver(names);
  it('matches each quote style, Св./Свети, a city and the national words exactly', () => {
    for (const cell of ['„Св. Измислена“', '"Св. Измислена"', '«Свети  Измислена»', 'св.измислена'])
      expect(resolve(cell)).toEqual({ kind: 'chapter', code: 'CH-01' });
    expect(resolve('Измислен град')).toEqual({ kind: 'chapter', code: 'CH-01' });
    expect(resolve('всички обители')).toEqual({ kind: 'national' });
    expect(resolve('  ')).toEqual({ kind: 'empty' });
  });

  it('never guesses: a one-letter typo is unknown', () => {
    expect(resolve('Примерна обителл')).toEqual({ kind: 'unknown' });
    expect(resolve('Примерна обител')).toEqual({ kind: 'chapter', code: 'CH-02' });
  });

  it('reads Latin look-alike letters as Cyrillic', () => {
    expect(normalizeChapter('Примерна oбитeл')).toBe(normalizeChapter('Примерна обител'));
  });
});

describe('categories', () => {
  const map = { sports: ['поход'], fundraiser: ['базар'], ceremony: ['встъпване', 'installation'] };
  it('takes the one matching category, else meeting (none or ambiguous)', () => {
    expect(categorize('Поход до хижата', map)).toEqual({ category: 'sports', match: 'one' });
    expect(categorize('Встъпване / Installation', map)).toEqual({
      category: 'ceremony',
      match: 'one',
    });
    expect(categorize('Разговор', map)).toEqual({ category: 'meeting', match: 'none' });
    expect(categorize('Поход и базар', map)).toEqual({ category: 'meeting', match: 'ambiguous' });
  });
});

describe('keys and report safety', () => {
  it('builds a 32-hex key that ignores case and spacing of the title', () => {
    const key = importKey('2026-09-15', 'CH-01', 'Заседание  на обителта');
    expect(key).toMatch(/^[0-9a-f]{32}$/);
    expect(importKey('2026-09-15', 'CH-01', 'заседание на обителта')).toBe(key);
    expect(importKey('2026-09-16', 'CH-01', 'заседание на обителта')).not.toBe(key);
  });

  it('prefixes spreadsheet formulas and refuses a report directory inside the repository', () => {
    expect(safeCell('=1+1')).toBe("'=1+1");
    expect(safeCell('@x')).toBe("'@x");
    expect(() => assertOutsideRepo(`${REPO_ROOT}/tmp-report`)).toThrow(ImportAbort);
    expect(() => assertOutsideRepo(REPO_ROOT)).toThrow(ImportAbort);
  });
});
