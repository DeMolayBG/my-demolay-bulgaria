import { toSofiaDateKey } from '@/i18n/public';
import { clock } from '@/lib/clock';

/** The Sofia date `offset` days from today (the app clock). */
export function dayOffset(offset = 0): string {
  return toSofiaDateKey(new Date(clock.now().getTime() + offset * 86_400_000));
}

/** The Monday of the week holding the date. */
export function mondayOf(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  const shift = (d.getUTCDay() + 6) % 7;
  return new Date(d.getTime() - shift * 86_400_000).toISOString().slice(0, 10);
}

export function addDaysTo(date: string, days: number): string {
  return new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}
