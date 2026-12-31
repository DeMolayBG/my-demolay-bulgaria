import type { PublicChapterRow, PublicEventRow } from '@db/contracts/publicSite';

import { dictionary } from '@web/i18n';
import { cn } from '@web/lib/cn';
import { eventDates, fill, localized, machineDate } from '@web/lib/publicFormat';
import { href, type Lang } from '@web/lib/routes';

/**
 * Upcoming events: title, dates, city, who holds it and the obligatory day. No address, and no page
 * of their own: a question about one goes to the enquiry form.
 */
export function EventCards({
  lang,
  events,
  chapters,
  headingLevel = 3,
}: {
  lang: Lang;
  events: PublicEventRow[];
  chapters: PublicChapterRow[];
  headingLevel?: 2 | 3;
}) {
  const t = dictionary(lang).events;
  const Heading = headingLevel === 2 ? 'h2' : 'h3';
  return (
    <ul className="grid gap-4 md:grid-cols-2">
      {events.map((event) => {
        const chapter = chapters.find((c) => c.id === event.chapter_id);
        const holder =
          event.scope === 'national'
            ? t.national
            : chapter
              ? localized(lang, chapter, 'name')
              : t.chapter;
        const days: Record<string, string> = t.obligatoryDays;
        const day = event.obligatory_day ? days[event.obligatory_day] : undefined;
        const title = localized(lang, event, 'title');
        const city = localized(lang, event, 'city');
        const join = href(lang, '/join');
        return (
          <li
            key={event.id}
            className={cn(
              'flex min-w-0 flex-col rounded-lg border border-t-4 border-border bg-card p-5',
              event.cancelled ? 'border-t-destructive' : 'border-t-gold',
            )}
          >
            {event.cancelled ? (
              <p className="mb-2 self-start rounded-md bg-destructive-soft px-2 py-1 text-sm font-bold text-destructive-soft-foreground">
                {t.cancelled}
              </p>
            ) : null}
            <Heading className="text-xl break-words">{title}</Heading>
            <p className="mt-2 font-bold">
              <time dateTime={machineDate(event)}>{eventDates(lang, event)}</time>
            </p>
            <p className="mt-1 text-muted-foreground">{city ? `${city} · ${holder}` : holder}</p>
            {day ? (
              <p className="mt-1 text-sm text-muted-foreground">
                {fill(t.obligatoryDay, { name: day })}
              </p>
            ) : null}
            <p className="mt-auto pt-3">
              <a
                href={chapter ? `${join}?chapter=${chapter.slug}` : join}
                className="inline-flex min-h-11 items-center font-bold text-primary underline underline-offset-4"
              >
                {t.ask}
                <span className="sr-only">: {title}</span>
              </a>
            </p>
          </li>
        );
      })}
    </ul>
  );
}
