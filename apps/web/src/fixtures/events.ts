import type { PublicEventRow } from '@db/contracts/publicSite';

import { fixtureChapters } from './chapters';

/** Fictional events, dated from `now` so that they are always ahead. Soonest first. */
export function fixtureEvents(now: Date = new Date()): PublicEventRow[] {
  /** The 15th of a later month, at a morning hour, so no time zone moves it to another day. */
  const at = (monthsAhead: number, day = 15) =>
    new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + monthsAhead, day, 9)).toISOString();

  const event = (
    n: number,
    title_en: string,
    title_bg: string,
    starts_at: string,
    rest: Partial<PublicEventRow> = {},
  ): PublicEventRow => {
    const chapter = fixtureChapters[0]!;
    return {
      id: `e0a00000-0000-4000-8000-00000000000${n}`,
      title_en,
      title_bg,
      starts_at,
      ends_at: starts_at,
      date_precision: 'exact',
      city_en: chapter.city_en,
      city_bg: chapter.city_bg,
      chapter_id: chapter.id,
      scope: 'chapter',
      obligatory_day: null,
      cancelled: false,
      ...rest,
    };
  };

  return [
    event(1, 'Demo installation of officers', 'Демо встъпване в длъжност', at(1)),
    event(2, 'Demo national gathering', 'Демо национална среща', at(2), {
      ends_at: at(2, 17),
      chapter_id: null,
      scope: 'national',
      city_en: 'Plovdiv',
      city_bg: 'Пловдив',
    }),
    event(3, 'Demo parents evening', 'Демо вечер на родителите', at(2, 20), {
      obligatory_day: 'parents',
      cancelled: true,
    }),
    event(4, 'Demo open ceremony', 'Демо открита церемония', at(3), { date_precision: 'month' }),
  ];
}
