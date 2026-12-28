import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { EmptyState } from '@/components/common/EmptyState';
import { ErrorState } from '@/components/common/ErrorState';
import { ListSkeleton } from '@/components/common/LoadingSkeletons';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { errorMessageKey } from '@/data/errors';
import { useMySubmissions, useWithdrawResource } from '@/data/hooks';
import type { LibrarySubmission, ReviewState } from '@/domain';
import { fieldWithFallback } from '@/domain/rules/translations';
import { useFormatters, useLocale } from '@/i18n/public';

const TONE: Record<ReviewState, 'warning' | 'success' | 'destructive' | 'neutral'> = {
  pending: 'warning',
  approved: 'success',
  rejected: 'destructive',
  withdrawn: 'neutral',
};

/** The member's own submissions with their state, the reason of a rejection and "Withdraw" (M2g.5). */
export function MySubmissions() {
  const { t } = useTranslation();
  const { lang } = useLocale();
  const fmt = useFormatters();
  const list = useMySubmissions();
  const withdraw = useWithdrawResource();
  const items = list.data ?? [];

  const onWithdraw = async (item: LibrarySubmission) => {
    try {
      await withdraw.mutateAsync(item.resource.id);
      toast.success(t('library.mine.withdrawn'));
    } catch (caught) {
      const { key, params } = errorMessageKey(caught);
      toast.error(t(key, params));
    }
  };

  return (
    <section aria-labelledby="library-mine-title" className="flex flex-col gap-3">
      <h2 id="library-mine-title" className="text-lg font-semibold">
        {t('library.mine.title')}
      </h2>
      <p role="status" className="sr-only">
        {list.isSuccess ? t('library.mine.count', { count: items.length }) : ''}
      </p>
      {list.isPending ? (
        <ListSkeleton rows={3} />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState variant="card" title={t('library.mine.empty')} />
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map((item) => (
            <li key={item.resource.id}>
              <Card>
                <CardContent className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium break-words">
                      {fieldWithFallback(item.resource.translations, 'title')[lang]}
                    </span>
                    <Badge variant={TONE[item.state]}>{t(`library.states.${item.state}`)}</Badge>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {t('library.mine.submitted', { date: fmt.date(item.submittedAt) })} ·{' '}
                    {item.resource.fileType.toUpperCase()} · {fmt.fileSize(item.resource.fileSize)}
                  </p>
                  {item.reason ? (
                    <p className="text-sm">{t('library.mine.reason', { reason: item.reason })}</p>
                  ) : null}
                  {item.state === 'pending' ? (
                    <div>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={withdraw.isPending}
                        onClick={() => void onWithdraw(item)}
                      >
                        {t('library.mine.withdraw')}
                      </Button>
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
