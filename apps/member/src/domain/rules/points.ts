import type { ISODate } from '../types/common';
import type {
  PointsActivityCode,
  PointsCategory,
  PointsCategoryCode,
  PointsTactic,
} from '../types/points';

/**
 * Brothers' points (M2k): the pure rules the mock enforces and the UI explains. SQL (band 99) is the source of
 * truth; `points.catalogue.test.ts` checks the catalogue below against the rows of
 * `supabase/migrations/20260101995020_points_catalogue.sql`, and `points.test.ts` checks the cycles against
 * `supabase/fixtures/points-rules.golden.json`, which the database test `99_points_golden.sql` also reads.
 */

/** The catalogue of the board document, without donations (owner answer Q4), and the two hidden rows. */
export const POINTS_CATALOGUE: readonly PointsCategory[] = [
  row(
    'ritual',
    'Присъствие на ритуал (официално събрание)',
    'Attending a ritual (official meeting)',
    30,
    true,
    'auto',
    1,
  ),
  row(
    'national_event',
    'Присъствие на национално събитие',
    'Attending a national event',
    20,
    true,
    'auto',
    2,
  ),
  row('rehearsal', 'Присъствие на репетиция', 'Attending a rehearsal', 15, true, 'auto', 3),
  row('sports', 'Присъствие на спортно събитие', 'Attending a sports event', 10, false, 'auto', 4),
  row(
    'mason_meeting',
    'Неформална среща с масон',
    'Informal meeting with a Mason',
    12,
    false,
    'auto',
    5,
  ),
  row(
    'informal_event',
    'Други неформални събития (празненства, Ден на образованието и др.)',
    'Other informal events (celebrations, Education Day, etc.)',
    5,
    false,
    'auto',
    6,
  ),
  row('brotherly_dinner', 'Братска вечеря', 'Brotherly dinner', 5, false, 'auto', 7),
  row('organise_event', 'Организиране на събитие', 'Organising an event', 20, false, 'recorded', 8),
  row(
    'project',
    'Разработване на проект или инициатива',
    'Developing a project or initiative',
    25,
    false,
    'recorded',
    9,
  ),
  row(
    'logistics',
    'Логистична помощ (подготовка на залата, материали)',
    'Logistics help (preparing the hall, materials)',
    10,
    false,
    'recorded',
    10,
  ),
  row(
    'presentation',
    'Презентация или лекция',
    'Giving a presentation or lecture',
    15,
    false,
    'recorded',
    11,
  ),
  row(
    'training',
    'Участие в обучения',
    'Taking part in training courses or events',
    10,
    false,
    'auto',
    12,
  ),
  row(
    'training_material',
    'Подготовка на обучителни материали или символична презентация',
    'Preparing training materials or a symbolic presentation',
    15,
    false,
    'recorded',
    13,
  ),
  row(
    'mentoring',
    'Наставничество на нов брат',
    'Mentoring a new brother',
    20,
    false,
    'recorded',
    14,
  ),
  row(
    'candidate_prep',
    'Помощ при подготовка на кандидат за втора степен',
    'Helping prepare a candidate for the second degree',
    15,
    false,
    'recorded',
    15,
  ),
  row(
    'brotherly_support',
    'Братска подкрепа или помощ',
    'Acts of brotherly support or help',
    10,
    false,
    'recorded',
    16,
  ),
  row(
    'positive_image',
    'Действия за положителния образ на обителта',
    'Actions that promote the chapter\u2019s positive image',
    15,
    false,
    'recorded',
    17,
  ),
  row(
    'discretion',
    'По преценка на Главния Съветник',
    'At the Master Councilor\u2019s discretion',
    1,
    false,
    'recorded',
    98,
  ),
  row(
    'exceptional',
    'Изключителни точки (одобрени от четиримата)',
    'Exceptional credit (approved by all four)',
    1,
    false,
    'recorded',
    99,
  ),
];

function row(
  code: PointsCategoryCode,
  bg: string,
  en: string,
  basePoints: number,
  official: boolean,
  source: 'auto' | 'recorded',
  sortOrder: number,
): PointsCategory {
  return { code, name: { bg, en }, basePoints, official, source, sortOrder, active: true };
}

/** Rows that never show in the activity list. */
export const POINTS_HIDDEN_CODES: readonly PointsCategoryCode[] = ['discretion', 'exceptional'];

/** The MC's discretion: 1 to 30. An exceptional credit: 1 to 50 (owner answer Q11). */
export const POINTS_DISCRETION_RANGE = { min: 1, max: 30 } as const;
export const POINTS_EXCEPTIONAL_RANGE = { min: 1, max: 50 } as const;
export const POINTS_REASON_LENGTH = { min: 5, max: 300 } as const;
/** A proposal expires after 30 days; the inactive list looks back 6 weeks; a contacted brother is hidden 14 days. */
export const POINTS_PROPOSAL_DAYS = 30;
export const POINTS_INACTIVE_DAYS = 42;
export const POINTS_CONTACTED_DAYS = 14;
export const POINTS_MAX_TACTICS = 15;
export const POINTS_TACTIC_LENGTH = 140;

/** Points an entry of the category is worth: official activities count double. */
export function pointsFor(category: Pick<PointsCategory, 'basePoints' | 'official'>): number {
  return category.basePoints * (category.official ? 2 : 1);
}

export function isRecordable(code: PointsCategoryCode): code is PointsActivityCode {
  const c = POINTS_CATALOGUE.find((x) => x.code === code);
  return c !== undefined && c.source === 'recorded' && !POINTS_HIDDEN_CODES.includes(code);
}

function dayNumber(d: ISODate): number {
  return Math.floor(Date.parse(`${d}T00:00:00Z`) / 86_400_000);
}

/**
 * The cycle (1 to 4) of a date in a term: weeks of 7 days from the term start, 13-week cycles (12 execution
 * weeks and a review week). Days before the start count as cycle 1; days after week 52 belong to cycle 4.
 */
export function pointsCycle(termStart: ISODate, on: ISODate): number {
  const days = dayNumber(on) - dayNumber(termStart);
  if (days < 0) return 1;
  return Math.min(4, Math.floor(Math.floor(days / 7) / 13) + 1);
}

/** The week within the cycle, 1 to 13 (13 is the review week). */
export function pointsCycleWeek(termStart: ISODate, on: ISODate): number {
  const days = dayNumber(on) - dayNumber(termStart);
  if (days < 0) return 1;
  const week = Math.floor(days / 7);
  if (week >= 52) return 13;
  return (week % 13) + 1;
}

/** The first day of the month a date falls in. */
export function pointsMonthOf(on: ISODate): ISODate {
  return `${on.slice(0, 7)}-01`;
}

/** Is the date a Monday (a plan week starts on a Monday)? */
export function isMonday(d: ISODate): boolean {
  return new Date(`${d}T00:00:00Z`).getUTCDay() === 1;
}

/** The weekly execution score: done ÷ planned, null when nothing was planned (never 0%). */
export function planScore(tactics: readonly PointsTactic[]): number | null {
  if (tactics.length === 0) return null;
  const done = tactics.filter((t) => t.done).length;
  return Math.round((done / tactics.length) * 10_000) / 10_000;
}

/** The text of a week's plan changes until the Sunday after the week. */
export function planEditable(weekStart: ISODate, today: ISODate): boolean {
  return dayNumber(today) <= dayNumber(weekStart) + 13;
}

/** `done` changes until the review week of the week's cycle ends (or the text deadline, whichever is later). */
export function planDoneEditable(
  termStart: ISODate | null,
  weekStart: ISODate,
  today: ISODate,
): boolean {
  const reviewEnd =
    termStart === null
      ? dayNumber(weekStart) + 13
      : dayNumber(termStart) + pointsCycle(termStart, weekStart) * 91 - 1;
  return dayNumber(today) <= Math.max(dayNumber(weekStart) + 13, reviewEnd);
}

/** Tactics the database accepts: up to 15, ids of 1 to 40 characters, texts of 1 to 140. */
export function validTactics(tactics: readonly PointsTactic[]): boolean {
  return (
    tactics.length <= POINTS_MAX_TACTICS &&
    tactics.every(
      (t) =>
        t.id.length >= 1 &&
        t.id.length <= 40 &&
        t.text.trim().length >= 1 &&
        t.text.trim().length <= POINTS_TACTIC_LENGTH &&
        typeof t.done === 'boolean',
    )
  );
}
