import type { LocalizedText, ObligatoryDayId } from '@/domain';
import type { Locale } from '@/i18n/config';
import { toSofiaDateKey, toSofiaMonthKey } from '@/i18n/format';

/**
 * How the public website (`apps/web`, `lib/publicFormat.ts` and `components/data/EventCards.tsx`)
 * words an event. `publicPreview.test.tsx` renders the website's own cards and compares.
 */

export interface PublicPreviewEvent {
  title: LocalizedText;
  startsAt: string;
  endsAt: string;
  datePrecision: 'exact' | 'month';
  city: LocalizedText;
  scope: 'national' | 'chapter';
  chapterName: LocalizedText | null;
  obligatoryDay: ObligatoryDayId | null;
  cancelled: boolean;
}

const LOCALE: Record<Locale, string> = { bg: 'bg-BG', en: 'en-GB' };
const TIME_ZONE = 'Europe/Sofia';

/** A day, a range of days, or only the month when the day is not yet chosen. */
export function publicEventDates(
  lang: Locale,
  event: Pick<PublicPreviewEvent, 'startsAt' | 'endsAt' | 'datePrecision'>,
): string {
  const month = event.datePrecision === 'month';
  const format = new Intl.DateTimeFormat(LOCALE[lang], {
    ...(!month && { day: 'numeric' }),
    month: 'long',
    year: 'numeric',
    timeZone: TIME_ZONE,
  });
  return month
    ? format.format(new Date(event.startsAt))
    : format.formatRange(new Date(event.startsAt), new Date(event.endsAt));
}

/** `public_events` lists an event until its day (or, for a month-only date, its month) has passed. */
export function isListedOnSite(
  event: { endsAt: string; datePrecision: 'exact' | 'month' },
  now: Date,
): boolean {
  const key = event.datePrecision === 'month' ? toSofiaMonthKey : toSofiaDateKey;
  return key(event.endsAt) >= key(now);
}
