import { useTranslation } from 'react-i18next';

import { DataTable, Section, type DataTableColumn } from '@/components/common';
import { usePointsLeadLag } from '@/data/hooks';
import type { ID, PointsLeadLagValues } from '@/domain';
import { useFormatters } from '@/i18n/public';

import { percent } from '../lib/labels';

type Key = keyof PointsLeadLagValues;
const LEAD: Key[] = ['executionAverage', 'eventsHeld', 'eventsPlanned', 'contacted'];
const LAG: Key[] = [
  'officialAttendanceRate',
  'points',
  'averagePerBrother',
  'activeBrothers',
  'newInitiates',
];
const RATES = new Set<Key>(['executionAverage', 'officialAttendanceRate']);

/** The lead and lag measures of the cycle next to the previous one (M2k.5), for the officers. */
export function LeadLagPanel({ chapterId }: { chapterId: ID }) {
  const { t } = useTranslation();
  const fmt = useFormatters();
  const leadLag = usePointsLeadLag(chapterId);
  const show = (key: Key, values: PointsLeadLagValues | null | undefined) => {
    if (!values) return '—';
    const v = values[key];
    if (RATES.has(key)) return percent(fmt.number, v);
    return v === null ? '—' : fmt.number(v, { maximumFractionDigits: 1 });
  };
  const rows = [...LEAD, ...LAG].map((key) => ({ key, lead: LEAD.includes(key) }));
  const columns: DataTableColumn<(typeof rows)[number]>[] = [
    {
      id: 'measure',
      header: t('points.leadLag.measure'),
      mobile: 'title',
      cell: (r) => t(`points.leadLag.m.${r.key}`),
    },
    {
      id: 'type',
      header: `${t('points.leadLag.lead')} / ${t('points.leadLag.lag')}`,
      cell: (r) => (r.lead ? t('points.leadLag.lead') : t('points.leadLag.lag')),
    },
    {
      id: 'current',
      header: t('points.leadLag.current'),
      align: 'end',
      cell: (r) => show(r.key, leadLag.data?.current),
    },
    {
      id: 'previous',
      header: t('points.leadLag.previous'),
      align: 'end',
      cell: (r) => show(r.key, leadLag.data?.previous),
    },
  ];
  return (
    <Section title={t('points.leadLag.title')} description={t('points.leadLag.description')}>
      <DataTable
        data={leadLag.data ? rows : undefined}
        isLoading={leadLag.isPending}
        error={leadLag.error}
        onRetry={() => void leadLag.refetch()}
        columns={columns}
        getRowId={(r) => r.key}
        caption={t('points.leadLag.caption')}
      />
    </Section>
  );
}
