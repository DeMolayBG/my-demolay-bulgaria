import { useTranslation } from 'react-i18next';

import { useAllLanguages } from '@/i18n/public';

import type { Locale } from '@/i18n/config';
import { cn } from '@/lib/utils';

import { publicEventDates, type PublicPreviewEvent } from '../publicPreview';

/**
 * The event as one language of the public website shows it. The texts are in that language, whatever
 * the language of the app.
 */
export function PublicEventPreview({ lang, event }: { lang: Locale; event: PublicPreviewEvent }) {
  const { i18n } = useTranslation();
  useAllLanguages();
  const t = i18n.getFixedT(lang);
  const holder =
    event.scope === 'national'
      ? t('eventsPublic.site.national')
      : (event.chapterName?.[lang] ?? t('eventsPublic.site.chapter'));
  const city = event.city[lang]?.trim();
  return (
    <div
      lang={lang}
      data-testid={`public-preview-${lang}`}
      className={cn(
        'flex min-w-0 flex-col gap-1 rounded-lg border border-t-4 bg-card p-4',
        event.cancelled ? 'border-t-destructive' : 'border-t-gold',
      )}
    >
      {event.cancelled ? (
        <p data-part="cancelled" className="font-bold text-destructive">
          {t('eventsPublic.site.cancelled')}
        </p>
      ) : null}
      <p data-part="title" className="font-heading text-xl break-words">
        {event.title[lang] || t('eventsPublic.site.noTitle')}
      </p>
      <p data-part="dates" className="font-bold">
        {publicEventDates(lang, event)}
      </p>
      <p data-part="place" className="break-words text-muted-foreground">
        {city ? `${city} · ${holder}` : holder}
      </p>
      {event.obligatoryDay ? (
        <p data-part="day" className="text-sm text-muted-foreground">
          {t('eventsPublic.site.obligatoryDay', {
            name: t(`eventsPublic.site.obligatoryDays.${event.obligatoryDay}`),
          })}
        </p>
      ) : null}
    </div>
  );
}
