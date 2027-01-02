import { useTranslation } from 'react-i18next';

import type { PointsTerm, PointsTermHeader } from '@/domain';
import { useFormatters, useLocalized } from '@/i18n/public';

/**
 * "Мандат на …, 01.09.2026 – 31.08.2027 · Цикъл 1, седмица 3": the scoring period of a table. A block
 * span, not a <p>, so it can sit in a card description that is itself a paragraph.
 */
export function TermLine({ term }: { term: PointsTerm | PointsTermHeader | null }) {
  const { t } = useTranslation();
  const fmt = useFormatters();
  const { text } = useLocalized();
  if (!term)
    return <span className="block text-sm text-muted-foreground">{t('points.term.none')}</span>;
  const name = term.mcName && text(term.mcName);
  const header = 'cycle' in term ? term : null;
  return (
    <span className="block text-sm text-muted-foreground">
      <span className="font-medium text-foreground">
        {name ? t('points.term.label', { name }) : t('points.term.noName')}
      </span>{' '}
      {t('points.term.dates', {
        from: fmt.date(`${term.startsOn}T12:00:00Z`),
        to: fmt.date(`${term.closedOn ?? term.endsOn}T12:00:00Z`),
      })}
      {header?.cycle && header.week ? (
        <>
          {' · '}
          {header.week === 13
            ? t('points.term.review', { cycle: header.cycle })
            : t('points.term.cycleWeek', { cycle: header.cycle, week: header.week })}
        </>
      ) : null}
    </span>
  );
}
