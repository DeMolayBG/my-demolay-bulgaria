import { useTranslation } from 'react-i18next';

import { EmptyState } from '@/components/common/EmptyState';
import { ErrorState } from '@/components/common/ErrorState';
import { ListSkeleton } from '@/components/common/LoadingSkeletons';
import { Button } from '@/components/ui/button';
import { useParentFeed } from '@/data/hooks';

import { ParentPostCard } from './ParentPostCard';

/** The published parents' posts, newest first, with "Load more" (M2g.9). */
export function ParentFeed() {
  const { t } = useTranslation();
  const feed = useParentFeed();
  const posts = feed.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <section aria-labelledby="parents-feed-title" className="flex flex-col gap-3">
      <h2 id="parents-feed-title" className="text-lg font-semibold">
        {t('parents.feed.title')}
      </h2>
      <p role="status" className="sr-only">
        {feed.isSuccess ? t('parents.feed.count', { count: posts.length }) : ''}
      </p>
      {feed.isPending ? (
        <ListSkeleton rows={3} />
      ) : feed.isError ? (
        <ErrorState error={feed.error} onRetry={() => void feed.refetch()} />
      ) : posts.length === 0 ? (
        <EmptyState variant="card" title={t('parents.feed.empty')} />
      ) : (
        <>
          <ul className="flex flex-col gap-3">
            {posts.map((post) => (
              <li key={post.id}>
                <ParentPostCard post={post} />
              </li>
            ))}
          </ul>
          {feed.hasNextPage ? (
            <Button
              variant="outline"
              className="self-start"
              disabled={feed.isFetchingNextPage}
              onClick={() => void feed.fetchNextPage()}
            >
              {t('parents.feed.loadMore')}
            </Button>
          ) : null}
        </>
      )}
    </section>
  );
}
