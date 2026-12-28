import { useTranslation } from 'react-i18next';

import { DataTable, EmptyState, type DataTableColumn } from '@/components/common';
import type { UsageBreakdownRow, UsageDimension } from '@/domain';
import { formatNumber, useLocale, useLocalized } from '@/i18n/public';

import { countryLabel, featureLabel } from './featureLabel';

export interface UsageBreakdownTableProps {
  dimension: UsageDimension;
  rows: UsageBreakdownRow[] | undefined;
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
  caption: string;
  /** Feature rows open the chapter split of that feature. */
  onOpenFeature?: (featureKey: string) => void;
}

/** One dimension as a sortable table (cards on phones); every row shows its real counts. */
export function UsageBreakdownTable({
  dimension,
  rows,
  isLoading,
  error,
  onRetry,
  caption,
  onOpenFeature,
}: UsageBreakdownTableProps) {
  const { t } = useTranslation();
  const { lang } = useLocale();
  const { text } = useLocalized();

  const name = (row: UsageBreakdownRow): string => {
    switch (dimension) {
      case 'feature':
        return featureLabel(row.featureKey ?? row.key, t);
      case 'chapter':
        return row.chapterName ? text(row.chapterName) : t('adminUsage.noChapter');
      case 'city':
        return `${row.city ?? t('adminUsage.unknown')}, ${countryLabel(row.countryCode, lang, t)}`;
      case 'country':
        return countryLabel(row.countryCode ?? row.key, lang, t);
      case 'device':
        return row.deviceClass
          ? t(`adminUsage.devices.${row.deviceClass}`)
          : t('adminUsage.unknown');
    }
  };

  const count = (value: number) => formatNumber(value, lang);
  const columns: DataTableColumn<UsageBreakdownRow>[] = [
    {
      id: 'name',
      header: t(`adminUsage.dimensions.${dimension}`),
      cell: name,
      sortValue: name,
      mobile: 'title',
    },
    {
      id: 'users',
      header: t('adminUsage.columns.users'),
      cell: (row) => count(row.users),
      sortValue: (row) => row.users,
      align: 'end',
    },
    {
      id: 'events',
      header: t(
        dimension === 'feature' ? 'adminUsage.columns.events' : 'adminUsage.columns.activity',
      ),
      cell: (row) => count(row.events),
      sortValue: (row) => row.events,
      align: 'end',
    },
    {
      id: 'sessions',
      header: t('adminUsage.columns.sessions'),
      cell: (row) => count(row.sessions),
      sortValue: (row) => row.sessions,
      align: 'end',
    },
  ];

  return (
    <DataTable
      data={rows}
      columns={columns}
      getRowId={(row) =>
        [row.key, row.featureKey, row.chapterId, row.countryCode, row.city, row.deviceClass].join(
          '|',
        )
      }
      getRowLabel={name}
      caption={caption}
      isLoading={isLoading}
      error={error}
      onRetry={onRetry}
      defaultSort={{ columnId: 'users', direction: 'desc' }}
      emptyState={<EmptyState title={t('adminUsage.empty')} />}
      onRowClick={
        dimension === 'feature' && onOpenFeature
          ? (row) => {
              const key = row.featureKey ?? row.key;
              if (key) onOpenFeature(key);
            }
          : undefined
      }
      pageSize={25}
    />
  );
}
