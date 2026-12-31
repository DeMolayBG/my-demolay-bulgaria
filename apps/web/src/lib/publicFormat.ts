import type { PublicChapterRow, PublicEventRow, PublicPostRow } from '@db/contracts/publicSite';

import { dictionary } from '@web/i18n';

import type { Lang } from './routes';

/* How the public data reads on a page. Dates are those of Bulgaria. */

const LOCALE: Record<Lang, string> = { bg: 'bg-BG', en: 'en-GB' };
const TIME_ZONE = 'Europe/Sofia';

/** The shape of a chapter or news slug; anything else is not looked up. */
export const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** The `title`, `city`, ... of a row in the page's language. */
export function localized<K extends string>(
  lang: Lang,
  row: Record<`${K}_${Lang}`, string>,
  key: K,
): string {
  return row[`${key}_${lang}`];
}

/** `{name}` placeholders of an interface text. */
export function fill(text: string, values: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (match, name: string) => String(values[name] ?? match));
}

export function formatDate(lang: Lang, iso: string): string {
  return new Intl.DateTimeFormat(LOCALE[lang], {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: TIME_ZONE,
  }).format(new Date(iso));
}

export function formatMonth(lang: Lang, iso: string): string {
  return new Intl.DateTimeFormat(LOCALE[lang], {
    month: 'long',
    year: 'numeric',
    timeZone: TIME_ZONE,
  }).format(new Date(iso));
}

/** The day in Bulgaria, or the month when the day is not yet chosen, as `<time dateTime>` wants it. */
export function machineDate(event: PublicEventRow): string {
  // Sweden writes dates as 2027-03-15.
  const day = new Intl.DateTimeFormat('sv-SE', { timeZone: TIME_ZONE }).format(
    new Date(event.starts_at),
  );
  return event.date_precision === 'month' ? day.slice(0, 7) : day;
}

/** A day, a range of days, or only the month when the day is not yet chosen. */
export function eventDates(lang: Lang, event: PublicEventRow): string {
  if (event.date_precision === 'month') return formatMonth(lang, event.starts_at);
  const format = new Intl.DateTimeFormat(LOCALE[lang], {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: TIME_ZONE,
  });
  return format.formatRange(new Date(event.starts_at), new Date(event.ends_at));
}

/** Events that are already soonest first, under their month. */
export function byMonth(lang: Lang, events: PublicEventRow[]) {
  const months: { month: string; events: PublicEventRow[] }[] = [];
  for (const event of events) {
    // Bulgarian month names are lower case; here the month starts a heading.
    const name = formatMonth(lang, event.starts_at);
    const month = name.charAt(0).toLocaleUpperCase(lang) + name.slice(1);
    const last = months.at(-1);
    if (last?.month === month) last.events.push(event);
    else months.push({ month, events: [event] });
  }
  return months;
}

/** By city, in the alphabet of the page's language. */
export function byCity(lang: Lang, chapters: PublicChapterRow[]): PublicChapterRow[] {
  return [...chapters].sort((a, b) =>
    localized(lang, a, 'city').localeCompare(localized(lang, b, 'city'), lang),
  );
}

/** Who a news item is for. A chapter that cannot be named is "a chapter". */
export function audienceName(
  lang: Lang,
  post: PublicPostRow,
  chapters: PublicChapterRow[],
): string {
  const t = dictionary(lang).news.audience;
  if (post.audience_scope === 'national') return t.national;
  if (post.audience_scope === 'europe') return t.europe;
  if (post.audience_scope === 'multi_chapter') return t.severalChapters;
  const chapter = chapters.find((c) => c.id === post.chapter_id);
  return chapter ? localized(lang, chapter, 'name') : t.chapter;
}
