import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { ConfirmDialog } from '@/components/common';
import { useProposePoints, useReversePoints } from '@/data/hooks';
import type { PointsEntry } from '@/domain';

/**
 * Reverses an award (M2k.4). In an open month one of the four reverses it at once; in a closed month the same dialog
 * sends an after-close reversal to the four. The reason is shown to every brother.
 */
export function ReverseDialog({
  entry,
  subjectId,
  monthClosed,
  onOpenChange,
}: {
  entry: PointsEntry | null;
  subjectId: string;
  monthClosed: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const reverse = useReversePoints();
  const propose = useProposePoints();
  return (
    <ConfirmDialog
      open={entry !== null}
      onOpenChange={onOpenChange}
      title={t('points.reverse.title')}
      description={monthClosed ? t('points.reverse.bodyClosed') : t('points.reverse.bodyOpen')}
      confirmLabel={t('points.reverse.confirm')}
      variant="destructive"
      reason={{
        label: t('points.reverse.reason'),
        description: t('points.manage.reasonWarning'),
        required: true,
        maxLength: 500,
      }}
      onConfirm={async ({ reason }) => {
        if (!entry) return;
        if (monthClosed) {
          await propose.mutateAsync({
            subjectId,
            activityDate: entry.activityDate,
            reason,
            reversesId: entry.id,
          });
          toast.success(t('points.reverse.proposed'));
        } else {
          await reverse.mutateAsync({ entryId: entry.id, reason: reason ?? '' });
          toast.success(t('points.reverse.done'));
        }
      }}
    />
  );
}
