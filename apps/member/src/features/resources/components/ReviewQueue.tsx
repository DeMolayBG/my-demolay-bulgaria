import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { usePolicy } from '@/auth';
import { EmptyState } from '@/components/common/EmptyState';
import { ErrorState } from '@/components/common/ErrorState';
import { InfoNotice } from '@/components/common/InfoNotice';
import { ListSkeleton } from '@/components/common/LoadingSkeletons';
import { ResponsiveDialog } from '@/components/common/ResponsiveDialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { errorMessageKey } from '@/data/errors';
import { useApproveResource, usePendingResources, useRejectResource } from '@/data/hooks';
import type { LibrarySubmission, ResourceView } from '@/domain';
import { fieldWithFallback } from '@/domain/rules/translations';
import { useFormatters, useLocale, useLocalized } from '@/i18n/public';

export interface ReviewQueueProps {
  /** Opens the file for review (the page's own download flow). */
  onOpen: (resource: ResourceView) => void;
}

/**
 * The approvers' queue (M2g.5): pending items of their scope, oldest first, with the sender's
 * display name, type, size, chapter and time; Open, Approve and Reject (with a reason the sender
 * reads). The Approve button is hidden on one's own item; the repository refuses it too.
 */
export function ReviewQueue({ onOpen }: ReviewQueueProps) {
  const { t } = useTranslation();
  const { lang } = useLocale();
  const { text } = useLocalized();
  const fmt = useFormatters();
  const policy = usePolicy();
  const queue = usePendingResources();
  const approve = useApproveResource();
  const [rejecting, setRejecting] = useState<LibrarySubmission | null>(null);
  const items = queue.data?.items ?? [];

  const onApprove = async (item: LibrarySubmission) => {
    try {
      await approve.mutateAsync(item.resource.id);
      toast.success(t('library.review.approved'));
    } catch (caught) {
      const { key, params } = errorMessageKey(caught);
      toast.error(t(key, params));
    }
  };

  return (
    <section aria-labelledby="library-review-title" className="flex flex-col gap-3">
      <h2 id="library-review-title" className="text-lg font-semibold">
        {t('library.review.title')}
      </h2>
      <InfoNotice>{t('library.review.notice')}</InfoNotice>
      <p role="status" className="sr-only">
        {queue.isSuccess ? t('library.review.count', { count: queue.data.total }) : ''}
      </p>
      {queue.isPending ? (
        <ListSkeleton rows={3} />
      ) : queue.isError ? (
        <ErrorState error={queue.error} onRetry={() => void queue.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState variant="card" title={t('library.review.empty')} />
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map((item) => {
            const resource = item.resource;
            const title = fieldWithFallback(resource.translations, 'title')[lang];
            return (
              <li key={resource.id}>
                <Card>
                  <CardContent className="flex flex-col gap-2">
                    <span className="font-medium break-words">{title}</span>
                    <p className="text-sm text-muted-foreground">
                      {t('library.review.from', { name: text(resource.uploader.displayName) })}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {t('library.review.where', {
                        chapter: resource.chapterName
                          ? text(resource.chapterName)
                          : t('library.review.national'),
                        type: resource.fileType.toUpperCase(),
                        size: fmt.fileSize(resource.fileSize),
                        date: fmt.dateTime(item.submittedAt),
                      })}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button variant="outline" size="sm" onClick={() => onOpen(resource)}>
                        {t('library.review.open')}
                      </Button>
                      {policy.canReviewResource(resource) ? (
                        <>
                          <Button
                            size="sm"
                            disabled={approve.isPending}
                            onClick={() => void onApprove(item)}
                          >
                            {t('library.review.approve')}
                          </Button>
                          <Button
                            variant="destructive"
                            size="sm"
                            onClick={() => setRejecting(item)}
                          >
                            {t('library.review.reject')}
                          </Button>
                        </>
                      ) : null}
                    </div>
                  </CardContent>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
      {rejecting ? (
        <RejectDialog
          key={rejecting.resource.id}
          resourceId={rejecting.resource.id}
          onClose={() => setRejecting(null)}
        />
      ) : null}
    </section>
  );
}

function RejectDialog({ resourceId, onClose }: { resourceId: string; onClose: () => void }) {
  const { t } = useTranslation();
  const id = useId();
  const reject = useRejectResource();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    setError(null);
    const text = reason.trim();
    if (text.length < 5 || text.length > 300) return setError(t('libraryDb.errors.reasonLength'));
    try {
      await reject.mutateAsync({ resourceId, reason: text });
      toast.success(t('library.review.rejected'));
      onClose();
    } catch (caught) {
      const { key, params } = errorMessageKey(caught);
      setError(t(key, params));
    }
  };

  return (
    <ResponsiveDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t('library.reject.title')}
      description={t('library.reject.description')}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('common.actions.cancel')}
          </Button>
          <Button variant="destructive" disabled={reject.isPending} onClick={() => void confirm()}>
            {t('library.reject.confirm')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-reason`}>{t('library.reject.reason')}</Label>
        <Textarea
          id={`${id}-reason`}
          value={reason}
          rows={3}
          maxLength={300}
          aria-invalid={error ? true : undefined}
          onChange={(event) => setReason(event.target.value)}
        />
        {error ? (
          <p role="alert" className="text-sm font-medium text-destructive">
            {error}
          </p>
        ) : null}
      </div>
    </ResponsiveDialog>
  );
}
