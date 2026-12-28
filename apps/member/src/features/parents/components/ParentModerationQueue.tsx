import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { EmptyState } from '@/components/common/EmptyState';
import { ErrorState } from '@/components/common/ErrorState';
import { InfoNotice } from '@/components/common/InfoNotice';
import { ListSkeleton } from '@/components/common/LoadingSkeletons';
import { Button } from '@/components/ui/button';
import { errorMessageKey } from '@/data/errors';
import { useApproveParentPost, usePendingParentPosts } from '@/data/hooks';
import { useFormatters, useLocalized } from '@/i18n/public';

import { ParentPostCard } from './ParentPostCard';
import { RejectParentPostDialog } from './RejectParentPostDialog';

/** The moderators' queue (M2g.9): pending posts, oldest first, with Approve and Reject. */
export function ParentModerationQueue() {
  const { t } = useTranslation();
  const { text } = useLocalized();
  const fmt = useFormatters();
  const queue = usePendingParentPosts();
  const approve = useApproveParentPost();
  const [rejecting, setRejecting] = useState<string | null>(null);
  const items = queue.data?.items ?? [];

  const onApprove = async (id: string) => {
    try {
      await approve.mutateAsync(id);
      toast.success(t('parents.review.approved'));
    } catch (caught) {
      const { key, params } = errorMessageKey(caught);
      toast.error(t(key, params));
    }
  };

  return (
    <section aria-labelledby="parents-review-title" className="flex flex-col gap-3">
      <h2 id="parents-review-title" className="text-lg font-semibold">
        {t('parents.review.title')}
      </h2>
      <InfoNotice>{t('parents.review.filesNotice')}</InfoNotice>
      <p role="status" className="sr-only">
        {queue.isSuccess ? t('parents.review.count', { count: queue.data.total }) : ''}
      </p>
      {queue.isPending ? (
        <ListSkeleton rows={2} />
      ) : queue.isError ? (
        <ErrorState error={queue.error} onRetry={() => void queue.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState variant="card" title={t('parents.review.empty')} />
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map((post) => (
            <li key={post.id}>
              <ParentPostCard
                post={post}
                meta={t('parents.review.from', {
                  name: text(post.authorName),
                  date: fmt.dateTime(post.createdAt),
                })}
              >
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    disabled={approve.isPending}
                    onClick={() => void onApprove(post.id)}
                  >
                    {t('parents.review.approve')}
                  </Button>
                  <Button variant="destructive" size="sm" onClick={() => setRejecting(post.id)}>
                    {t('parents.review.reject')}
                  </Button>
                </div>
              </ParentPostCard>
            </li>
          ))}
        </ul>
      )}
      {rejecting ? (
        <RejectParentPostDialog
          key={rejecting}
          postId={rejecting}
          onClose={() => setRejecting(null)}
        />
      ) : null}
    </section>
  );
}
