import type { ISODate } from '../types/common';

/**
 * Pure rules of membership applications (M2h.4), shared by the form, the mock and later the server.
 * The SQL twins are named on each function.
 */

/** Whole years between the birth date and the day (`internal.apply_age`). */
export function applicationAge(birthDate: ISODate, on: ISODate): number {
  const [by, bm, bd] = birthDate.split('-').map(Number) as [number, number, number];
  const [y, m, d] = on.split('-').map(Number) as [number, number, number];
  let age = y - by;
  if (m < bm || (m === bm && d < bd)) age -= 1;
  return age;
}

/** Lower case, single spaces, no dots or commas (`internal.apply_norm_name`). */
export function normalizeCandidateName(name: string | null | undefined): string | null {
  const out = (name ?? '').replace(/[.,]/g, ' ').toLowerCase().replace(/\s+/g, ' ').trim();
  return out === '' ? null : out;
}

/** The spellings of an applicant's name the Scribe may have typed (`internal.apply_name_forms`). */
export function candidateNameForms(names: {
  firstNameEn: string | null;
  middleNameEn: string | null;
  lastNameEn: string | null;
  firstNameBg: string | null;
  lastNameBg: string | null;
}): string[] {
  const join = (...parts: Array<string | null>) =>
    parts.some((p) => p === null) ? null : normalizeCandidateName(parts.join(' '));
  return [
    join(names.firstNameEn, names.lastNameEn),
    join(names.firstNameEn, names.middleNameEn, names.lastNameEn),
    join(names.lastNameEn, names.firstNameEn),
    join(names.firstNameBg, names.lastNameBg),
    join(names.lastNameBg, names.firstNameBg),
  ].filter((form): form is string => form !== null);
}

/** Adds days to a calendar date. */
export function addDaysIso(day: ISODate, days: number): ISODate {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Adds months to a calendar date (Postgres clamps to the month's last day). */
export function addMonthsIso(day: ISODate, months: number): ISODate {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const lastDay = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, lastDay))).toISOString().slice(0, 10);
}
