import { MessageSquareIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { EmptyState } from '@/components/common/EmptyState';
import { ErrorState } from '@/components/common/ErrorState';
import { ListSkeleton } from '@/components/common/LoadingSkeletons';
import { Button } from '@/components/ui/button';
import { useCommentCounts, useParentFeed } from '@/data/hooks';
import { CommentCount } from '@/features/comments/components/CommentCount';
import { paths } from '@/lib/routes';

import { ParentPostCard } from './ParentPostCard';

/**
 * The published parents' posts, newest first, with "Load more" (M2g.9). Each card shows its number of
 * comments and opens the post with its comments (`?post=<id>`). Counts are asked for the first 50
 * posts, the most `comment_counts` takes.
 */
export function ParentFeed() {
  const { t } = useTranslation();
  const feed = useParentFeed();
  const posts = feed.data?.pages.flatMap((page) => page.items) ?? [];
  const counts = useCommentCounts(
    'parent_post',
    posts.slice(0, 50).map((post) => post.id),
  );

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
                <ParentPostCard post={post}>
                  <div className="flex flex-wrap items-center gap-3 pt-1 text-sm">
                    <CommentCount count={counts.data?.[post.id]} />
                    <Button asChild variant="outline" size="sm">
                      <Link
                        to={paths.parents({ post: post.id })}
                        aria-label={t('parents.feed.openComments', { title: post.title })}
                      >
                        <MessageSquareIcon aria-hidden="true" />
                        {t('parents.feed.comments')}
                      </Link>
                    </Button>
                  </div>
                </ParentPostCard>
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
