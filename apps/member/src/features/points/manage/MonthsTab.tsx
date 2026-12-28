import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import {
  ConfirmDialog,
  DataTable,
  EmptyState,
  Section,
  type DataTableColumn,
} from '@/components/common';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useClosePointsMonth } from '@/data/hooks';
import type { PointsConsole, PointsGiverRow, PointsMonth } from '@/domain';
import { useFormatters } from '@/i18n/public';

import { capacityLabel, sourceLabel } from '../lib/labels';

/**
 * The months tab (M2k.4): the months of the term, closed in order by the MC once ended (after that any change needs
 * the four), and the points given per month by office: never by name.
 */
export function MonthsTab({ console }: { console: PointsConsole }) {
  const { t } = useTranslation();
  const fmt = useFormatters();
  const close = useClosePointsMonth();
  const [closing, setClosing] = useState<PointsMonth | null>(null);
  const mc = console.capacities.includes('mc');
  const month = (m: string) => fmt.monthYear(`${m}T12:00:00Z`);

  const columns: DataTableColumn<PointsMonth>[] = [
    { id: 'month', header: t('points.months.month'), mobile: 'title', cell: (m) => month(m.month) },
    {
      id: 'state',
      header: t('points.months.state'),
      cell: (m) => (
        <Badge variant={m.state === 'closed' ? 'neutral' : m.state === 'open' ? 'info' : 'outline'}>
          {t(`points.months.states.${m.state}`)}
        </Badge>
      ),
    },
    {
      id: 'entries',
      header: t('points.months.entries'),
      align: 'end',
      cell: (m) => fmt.number(m.entries),
    },
    {
      id: 'brothers',
      header: t('points.months.brothers'),
      align: 'end',
      cell: (m) => fmt.number(m.brothers),
    },
    {
      id: 'total',
      header: t('points.months.total'),
      align: 'end',
      cell: (m) => fmt.number(m.total),
    },
  ];
  if (mc)
    columns.push({
      id: 'actions',
      header: t('points.entry.actions'),
      hideHeader: true,
      interactive: true,
      mobile: 'full',
      cell: (m) =>
        m.closable ? (
          <Button size="sm" variant="outline" onClick={() => setClosing(m)}>
            {t('points.months.close', { month: month(m.month) })}
          </Button>
        ) : null,
    });

  const giverColumns: DataTableColumn<PointsGiverRow>[] = [
    { id: 'month', header: t('points.months.month'), mobile: 'title', cell: (g) => month(g.month) },
    {
      id: 'capacity',
      header: t('points.givers.capacity'),
      cell: (g) => capacityLabel(t, g.capacity),
    },
    { id: 'source', header: t('points.entry.source'), cell: (g) => sourceLabel(t, g.source) },
    {
      id: 'entries',
      header: t('points.months.entries'),
      align: 'end',
      cell: (g) => fmt.number(g.entries),
    },
    {
      id: 'points',
      header: t('points.months.total'),
      align: 'end',
      cell: (g) => fmt.number(g.points),
    },
  ];

  return (
    <div className="flex flex-col gap-8">
      <DataTable
        data={console.months}
        columns={columns}
        getRowId={(m) => m.month}
        caption={t('points.months.caption')}
        showCaption
        emptyState={<EmptyState variant="compact" title={t('points.months.empty')} />}
      />
      <Section title={t('points.givers.caption')}>
        <DataTable
          data={console.awardsByGiver}
          columns={giverColumns}
          getRowId={(g) => `${g.month}-${g.capacity}-${g.source}`}
          caption={t('points.givers.caption')}
          emptyState={<EmptyState variant="compact" title={t('points.givers.empty')} />}
        />
      </Section>
      <ConfirmDialog
        open={closing !== null}
        onOpenChange={(o) => {
          if (!o) setClosing(null);
        }}
        title={closing ? t('points.months.closeTitle', { month: month(closing.month) }) : ''}
        description={t('points.months.closeBody')}
        confirmLabel={t('points.months.closeConfirm')}
        onConfirm={async () => {
          if (!closing) return;
          await close.mutateAsync({ chapterId: console.chapterId, month: closing.month });
          toast.success(t('points.months.closed'));
        }}
      />
    </div>
  );
}
