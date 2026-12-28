import { useTranslation } from 'react-i18next';

import { useCan } from '@/auth';
import { DataTable, EmptyState, SectionCard, type DataTableColumn } from '@/components/common';
import { Button } from '@/components/ui/button';
import { useRecentSessions, useUsageBreakdown } from '@/data/hooks';
import type { UsageGeoAttribution, UsageRange, UsageRecentSession } from '@/domain';
import { formatDateTime, useLocale, useLocalized } from '@/i18n/public';

import { countryLabel } from './featureLabel';
import { UsageBreakdownTable } from './UsageBreakdownTable';
import { UsageMap } from './UsageMap';

export interface UsageWhereFromProps {
  range: UsageRange;
  geo: UsageGeoAttribution | null | undefined;
  onOpenUser: (userId: string) => void;
}

/**
 * Countries and cities with the dot map. Holders of analytics.user.read also see the recent
 * sign-ins with the full address; each load of that table is audited by the repository.
 */
export function UsageWhereFrom({ range, geo, onOpenUser }: UsageWhereFromProps) {
  const { t } = useTranslation();
  const canSeePeople = useCan('analytics.user.read');
  const countries = useUsageBreakdown('country', range);
  const cities = useUsageBreakdown('city', range);

  return (
    <div className="flex flex-col gap-4">
      <SectionCard title={t('adminUsage.where.mapTitle')} headingLevel={3}>
        {countries.data ? <UsageMap countries={countries.data.rows} /> : null}
        <p className="mt-2 text-xs text-muted-foreground">
          {geo
            ? t('adminUsage.where.attribution', { source: geo.source, version: geo.version })
            : t('adminUsage.where.attributionDefault')}
        </p>
      </SectionCard>
      <UsageBreakdownTable
        dimension="country"
        caption={t('adminUsage.dimensions.country')}
        rows={countries.data?.rows}
        isLoading={countries.isPending}
        error={countries.error}
        onRetry={() => void countries.refetch()}
      />
      <UsageBreakdownTable
        dimension="city"
        caption={t('adminUsage.dimensions.city')}
        rows={cities.data?.rows}
        isLoading={cities.isPending}
        error={cities.error}
        onRetry={() => void cities.refetch()}
      />
      {canSeePeople ? <RecentSignIns onOpenUser={onOpenUser} /> : null}
    </div>
  );
}

function RecentSignIns({ onOpenUser }: { onOpenUser: (userId: string) => void }) {
  const { t } = useTranslation();
  const { lang } = useLocale();
  const { text } = useLocalized();
  const recent = useRecentSessions(50);

  const columns: DataTableColumn<UsageRecentSession>[] = [
    {
      id: 'member',
      header: t('adminUsage.columns.member'),
      cell: (row) => (
        <Button variant="link" className="h-auto p-0" onClick={() => onOpenUser(row.member.id)}>
          {text(row.member.displayName)}
        </Button>
      ),
      sortValue: (row) => text(row.member.displayName),
      mobile: 'title',
      interactive: true,
    },
    {
      id: 'time',
      header: t('adminUsage.columns.time'),
      cell: (row) => formatDateTime(row.startedAt, lang),
      sortValue: (row) => row.startedAt,
    },
    {
      id: 'place',
      header: t('adminUsage.columns.place'),
      cell: (row) =>
        `${row.city ?? t('adminUsage.unknown')}, ${countryLabel(row.countryCode, lang, t)}`,
    },
    {
      id: 'device',
      header: t('adminUsage.columns.device'),
      cell: (row) =>
        [row.deviceClass ? t(`adminUsage.devices.${row.deviceClass}`) : null, row.uaFamily]
          .filter(Boolean)
          .join(' · ') || t('adminUsage.unknown'),
    },
    {
      id: 'ip',
      header: t('adminUsage.columns.ip'),
      cell: (row) => <span className="font-mono text-xs">{row.ip ?? t('adminUsage.unknown')}</span>,
    },
  ];

  return (
    <SectionCard
      title={t('adminUsage.where.recentTitle')}
      description={t('adminUsage.auditedNotice')}
      headingLevel={3}
      flush
    >
      <DataTable
        data={recent.data?.items}
        columns={columns}
        getRowId={(row) => `${row.member.id}-${row.startedAt}`}
        getRowLabel={(row) => text(row.member.displayName)}
        caption={t('adminUsage.where.recentTitle')}
        isLoading={recent.isPending}
        error={recent.error}
        onRetry={() => void recent.refetch()}
        emptyState={<EmptyState title={t('adminUsage.empty')} />}
        defaultSort={{ columnId: 'time', direction: 'desc' }}
        pageSize={25}
      />
    </SectionCard>
  );
}
