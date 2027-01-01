import { clock } from '../lib/clock';

/**
 * A birth date (YYYY-MM-DD) `years` years and 30 days before `now` (the app clock by default), so the
 * person is exactly `years` old on any day of the year. A fixed month and day would make the age
 * one lower until that date each year and break tests near an age limit in January.
 */
export function bornYearsAgo(years: number, now: Date = clock.now()): string {
  const born = new Date(
    Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth(), now.getUTCDate() - 30),
  );
  return born.toISOString().slice(0, 10);
}
