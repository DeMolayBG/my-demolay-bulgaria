import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { DataTable, EmptyState, SegmentedFilter, type DataTableColumn } from '@/components/common';
import type { PointsChapterRow, PointsChapterTable } from '@/domain';
import { useFormatters, useLocalized } from '@/i18n/public';
import { paths } from '@/lib/routes';

type Order = 'name' | 'total';

/**
 * The chapter table (M2k.3): every brother with his official, unofficial and total points. Two orders only, by name or
 * most points first: never a "lowest" list. On phones the rows become cards.
 */
export function PointsTable({
  table,
  termId,
}: {
  table: PointsChapterTable;
  termId: string | null;
}) {
  const { t } = useTranslation();
  const fmt = useFormatters();
  const { text } = useLocalized();
  const [order, setOrder] = useState<Order>('name');
  const rows = useMemo(() => {
    const list = [...table.rows];
    if (order === 'total')
      list.sort(
        (a, b) => b.total - a.total || text(a.displayName).localeCompare(text(b.displayName)),
      );
    return list;
  }, [table.rows, order, text]);

  const columns: DataTableColumn<PointsChapterRow>[] = [
    {
      id: 'name',
      header: t('points.table.name'),
      mobile: 'title',
      interactive: true,
      cell: (row) => (
        <Link
          className="font-medium underline-offset-4 focus-ring hover:underline"
          to={paths.pointsPerson(row.subjectId, termId ? { term: termId } : undefined)}
        >
          {text(row.displayName)}
        </Link>
      ),
    },
    {
      id: 'official',
      header: t('points.table.official'),
      align: 'end',
      cell: (row) => fmt.number(row.official),
    },
    {
      id: 'unofficial',
      header: t('points.table.unofficial'),
      align: 'end',
      cell: (row) => fmt.number(row.unofficial),
    },
    {
      id: 'total',
      header: t('points.table.total'),
      align: 'end',
      cell: (row) => <span className="font-semibold">{fmt.number(row.total)}</span>,
    },
  ];

  return (
    <DataTable
      data={rows}
      columns={columns}
      getRowId={(row) => row.subjectId}
      caption={t('points.table.caption')}
      emptyState={<EmptyState variant="compact" title={t('points.table.empty')} />}
      toolbar={
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SegmentedFilter
            label={t('points.table.sortLabel')}
            value={order}
            onValueChange={setOrder}
            options={[
              { value: 'name', label: t('points.table.sortName') },
              { value: 'total', label: t('points.table.sortTotal') },
            ]}
          />
          <p className="text-sm font-medium">
            {t('points.table.chapterTotal', { total: fmt.number(table.chapterTotal) })}
          </p>
        </div>
      }
    />
  );
}
