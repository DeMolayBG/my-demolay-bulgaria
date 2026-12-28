import { looksLikeSerial, serialToIso } from '../people-import/serial.ts';

/** Dates of the schedule (M2h.5 rule 2): ISO, DD.MM.YYYY, DD/MM/YYYY (an optional "г.") and Excel serials. */
function valid(y: number, m: number, d: number): string | null {
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d)
    return null;
  return date.toISOString().slice(0, 10);
}

export function parseDate(text: string): string | null {
  const t = text.trim().replace(/\s*г\.?$/u, '');
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  if (m) return valid(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(t);
  if (m) return valid(Number(m[3]), Number(m[2]), Number(m[1]));
  if (looksLikeSerial(t)) return serialToIso(Number(t));
  return null;
}

/** 0 = Monday … 6 = Sunday. */
export function weekdayOf(iso: string): number {
  return (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7;
}

const DAYS: Array<[number, RegExp]> = [
  [0, /^(понеделник|пон|пн)\.?$/u],
  [1, /^(вторник|вт)\.?$/u],
  [2, /^(сряда|ср)\.?$/u],
  [3, /^(четвъртък|чет|чт)\.?$/u],
  [4, /^(петък|пет|пт)\.?$/u],
  [5, /^(събота|съб|сб)\.?$/u],
  [6, /^(неделя|нед|нд)\.?$/u],
];

/** The weekday of the `Ден` cell, or null when the cell is empty or not a Bulgarian day name. */
export function parseWeekday(text: string): number | null {
  const t = text.trim().toLowerCase();
  return DAYS.find(([, re]) => re.test(t))?.[0] ?? null;
}

const pad = (n: string) => n.padStart(2, '0');
const TIME =
  /(?<![\d.:])([01]?\d|2[0-3])[:.]([0-5]\d)(?:\s*ч\.?)?(?:\s*[-–—]\s*([01]?\d|2[0-3])[:.]([0-5]\d))?(?![\d.:]*\d)/u;

/** A time in the notes (`18:30`, `18.30 ч.`, `18:30–20:00`), or null. A date such as 15.09.2026 is not a time. */
export function extractTime(notes: string): { start: string; end?: string } | null {
  const m = TIME.exec(notes);
  if (!m) return null;
  const start = `${pad(m[1] as string)}:${m[2]}`;
  return m[3] ? { start, end: `${pad(m[3])}:${m[4]}` } : { start };
}
