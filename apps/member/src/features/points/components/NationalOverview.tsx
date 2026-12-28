import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { useCan } from '@/auth';
import { DataTable, EmptyState, Section, type DataTableColumn } from '@/components/common';
import { usePointsNational } from '@/data/hooks';
import type { PointsNationalRow } from '@/domain';
import { useFormatters, useLocalized } from '@/i18n/public';
import { paths } from '@/lib/routes';

import { percent } from '../lib/labels';

/** The national readers' view (M2k.3): per chapter totals and rates, never a brother's name. */
export function NationalOverview() {
  const { t } = useTranslation();
  const fmt = useFormatters();
  const { text } = useLocalized();
  const admin = useCan('points.admin');
  const overview = usePointsNational();
  const columns: DataTableColumn<PointsNationalRow>[] = [
    {
      id: 'chapter',
      header: t('points.national.chapter'),
      mobile: 'title',
      interactive: admin,
      cell: (row) =>
        admin ? (
          <Link
            className="font-medium underline-offset-4 focus-ring hover:underline"
            to={paths.chapterPoints({ chapter: row.chapterId })}
          >
            {text(row.chapterName)}
          </Link>
        ) : (
          text(row.chapterName)
        ),
    },
    {
      id: 'total',
      header: t('points.terms.points'),
      align: 'end',
      cell: (r) => fmt.number(r.total),
    },
    {
      id: 'average',
      header: t('points.terms.average'),
      align: 'end',
      cell: (r) =>
        r.averagePerBrother === null
          ? '—'
          : fmt.number(r.averagePerBrother, { maximumFractionDigits: 1 }),
    },
    {
      id: 'attendance',
      header: t('points.terms.attendance'),
      align: 'end',
      cell: (r) => percent(fmt.number, r.officialAttendanceRate),
    },
    {
      id: 'execution',
      header: t('points.terms.execution'),
      align: 'end',
      cell: (r) => percent(fmt.number, r.executionAverage),
    },
  ];
  return (
    <Section title={t('points.national.title')} description={t('points.national.description')}>
      <DataTable
        data={overview.data}
        isLoading={overview.isPending}
        error={overview.error}
        onRetry={() => void overview.refetch()}
        columns={columns}
        getRowId={(r) => r.chapterId}
        caption={t('points.national.title')}
        emptyState={<EmptyState variant="compact" title={t('points.national.empty')} />}
      />
    </Section>
  );
}
