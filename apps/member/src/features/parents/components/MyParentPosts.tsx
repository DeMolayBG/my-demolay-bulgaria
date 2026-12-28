import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { EmptyState } from '@/components/common/EmptyState';
import { ErrorState } from '@/components/common/ErrorState';
import { ListSkeleton } from '@/components/common/LoadingSkeletons';
import { Button } from '@/components/ui/button';
import { errorMessageKey } from '@/data/errors';
import { useMyParentPosts, useWithdrawParentPost } from '@/data/hooks';
import { useFormatters } from '@/i18n/public';

import { ParentPostCard } from './ParentPostCard';

/** The author's own posts (M2g.9): the status, the reason of a rejection, and Withdraw. */
export function MyParentPosts() {
  const { t } = useTranslation();
  const fmt = useFormatters();
  const mine = useMyParentPosts();
  const withdraw = useWithdrawParentPost();
  const posts = mine.data ?? [];

  const onWithdraw = async (id: string) => {
    try {
      await withdraw.mutateAsync(id);
      toast.success(t('parents.mine.withdrawn'));
    } catch (caught) {
      const { key, params } = errorMessageKey(caught);
      toast.error(t(key, params));
    }
  };

  return (
    <section aria-labelledby="parents-mine-title" className="flex flex-col gap-3">
      <h2 id="parents-mine-title" className="text-lg font-semibold">
        {t('parents.mine.title')}
      </h2>
      {mine.isPending ? (
        <ListSkeleton rows={2} />
      ) : mine.isError ? (
        <ErrorState error={mine.error} onRetry={() => void mine.refetch()} />
      ) : posts.length === 0 ? (
        <EmptyState variant="card" title={t('parents.mine.empty')} />
      ) : (
        <ul className="flex flex-col gap-3">
          {posts.map((post) => (
            <li key={post.id}>
              <ParentPostCard
                post={post}
                showStatus
                meta={t('parents.mine.sentOn', { date: fmt.date(post.createdAt) })}
              >
                {post.status === 'rejected' && post.rejectReason ? (
                  <p className="text-sm">
                    {t('parents.mine.reason', { reason: post.rejectReason })}
                  </p>
                ) : null}
                {post.status === 'pending' || post.status === 'published' ? (
                  <Button
                    variant="outline"
                    size="sm"
                    className="self-start"
                    disabled={withdraw.isPending}
                    onClick={() => void onWithdraw(post.id)}
                  >
                    {t('parents.mine.withdraw')}
                  </Button>
                ) : null}
              </ParentPostCard>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
