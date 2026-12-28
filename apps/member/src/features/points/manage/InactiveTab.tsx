import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { DataTable, EmptyState, InfoNotice, type DataTableColumn } from '@/components/common';
import { Button } from '@/components/ui/button';
import { useMarkContacted, usePointsInactive } from '@/data/hooks';
import { errorMessageKey } from '@/data/errors';
import type { PointsInactiveRow } from '@/domain';
import { useFormatters, useLocalized } from '@/i18n/public';

/** The inactive tab (M2k.4): active brothers with no attendance for six weeks; officers only, never shown to others. */
export function InactiveTab({ chapterId }: { chapterId: string }) {
  const { t } = useTranslation();
  const fmt = useFormatters();
  const { text } = useLocalized();
  const inactive = usePointsInactive(chapterId);
  const reached = useMarkContacted();
  const columns: DataTableColumn<PointsInactiveRow>[] = [
    {
      id: 'name',
      header: t('points.table.name'),
      mobile: 'title',
      cell: (r) => text(r.displayName),
    },
    {
      id: 'last',
      header: t('points.inactive.lastPresent'),
      cell: (r) =>
        r.lastPresent ? fmt.date(`${r.lastPresent}T12:00:00Z`) : t('points.inactive.never'),
    },
    {
      id: 'actions',
      header: t('points.entry.actions'),
      hideHeader: true,
      interactive: true,
      mobile: 'full',
      cell: (r) => (
        <Button
          size="sm"
          variant="outline"
          disabled={reached.isPending}
          aria-label={t('points.inactive.reachedFor', { name: text(r.displayName) })}
          onClick={() =>
            reached.mutate(r.subjectId, {
              onSuccess: () => toast.success(t('points.inactive.reachedDone')),
              onError: (error) => {
                const { key, params } = errorMessageKey(error);
                toast.error(t(key, params));
              },
            })
          }
        >
          {t('points.inactive.reached')}
        </Button>
      ),
    },
  ];
  return (
    <div className="flex flex-col gap-4">
      <InfoNotice tone="neutral" title={t('points.inactive.title')}>
        {t('points.inactive.description')}
      </InfoNotice>
      <DataTable
        data={inactive.data}
        isLoading={inactive.isPending}
        error={inactive.error}
        onRetry={() => void inactive.refetch()}
        columns={columns}
        getRowId={(r) => r.subjectId}
        caption={t('points.inactive.caption')}
        emptyState={<EmptyState variant="compact" title={t('points.inactive.empty')} />}
      />
    </div>
  );
}
