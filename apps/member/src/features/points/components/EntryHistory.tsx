import { useTranslation } from 'react-i18next';

import { DataTable, EmptyState, type DataTableColumn } from '@/components/common';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { usePointsCatalogue } from '@/data/hooks';
import type { PointsEntry } from '@/domain';
import { useFormatters, useLocalized } from '@/i18n/public';

import { capacityLabel, categoryName, sourceLabel } from '../lib/labels';

/**
 * A brother's history (M2k.3): each entry with the activity and its date, the month it is booked in, the points, where
 * it came from (the office of the giver, never his name) and the reason, open to every reader. An officer gets the
 * "Reverse" action on a live award.
 */
export function EntryHistory({
  entries,
  onReverse,
}: {
  entries: PointsEntry[];
  onReverse?: (entry: PointsEntry) => void;
}) {
  const { t } = useTranslation();
  const fmt = useFormatters();
  const { text } = useLocalized();
  const catalogue = usePointsCatalogue();
  const date = (d: string) => fmt.date(`${d}T12:00:00Z`);

  const columns: DataTableColumn<PointsEntry>[] = [
    {
      id: 'activity',
      header: t('points.entry.activity'),
      mobile: 'title',
      cell: (e) => (
        <span className="flex flex-wrap items-center gap-2">
          {e.kind === 'reversal' ? `${t('points.entry.reversal')}: ` : null}
          {categoryName(catalogue.data, e.categoryCode, text)}
          {e.multiplier === 2 ? (
            <span className="text-xs text-muted-foreground">({t('points.entry.official')})</span>
          ) : null}
          {e.reversed ? <Badge variant="neutral">{t('points.entry.reversed')}</Badge> : null}
        </span>
      ),
    },
    { id: 'date', header: t('points.entry.date'), cell: (e) => date(e.activityDate) },
    {
      id: 'booked',
      header: t('points.entry.booked'),
      cell: (e) => fmt.monthYear(`${e.bookedMonth}T12:00:00Z`),
    },
    {
      id: 'points',
      header: t('points.entry.points'),
      align: 'end',
      cell: (e) => (
        <span className="font-semibold tabular-nums-lining">
          {e.kind === 'reversal' ? `−${fmt.number(e.points)}` : `+${fmt.number(e.points)}`}
        </span>
      ),
    },
    {
      id: 'source',
      header: t('points.entry.source'),
      cell: (e) =>
        e.giverCapacity
          ? `${sourceLabel(t, e.source)} · ${capacityLabel(t, e.giverCapacity)}`
          : sourceLabel(t, e.source),
    },
    {
      id: 'reason',
      header: t('points.entry.reason'),
      mobile: 'full',
      cell: (e) => e.reason ?? '—',
    },
  ];
  if (onReverse)
    columns.push({
      id: 'actions',
      header: t('points.entry.actions'),
      hideHeader: true,
      mobile: 'full',
      interactive: true,
      cell: (e) =>
        e.kind === 'award' && !e.reversed ? (
          <Button
            variant="outline"
            size="sm"
            aria-label={t('points.reverse.actionFor', { date: date(e.activityDate) })}
            onClick={() => onReverse(e)}
          >
            {t('points.reverse.action')}
          </Button>
        ) : null,
    });

  return (
    <DataTable
      data={entries}
      columns={columns}
      getRowId={(e) => e.id}
      caption={t('points.history.caption')}
      emptyState={<EmptyState variant="compact" title={t('points.history.empty')} />}
    />
  );
}
