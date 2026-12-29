import { ArrowLeftIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { ErrorState } from '@/components/common/ErrorState';
import { ListSkeleton } from '@/components/common/LoadingSkeletons';
import { Button } from '@/components/ui/button';
import { useParentPost } from '@/data/hooks';
import { CommentSection } from '@/features/comments/components/CommentSection';
import type { ID } from '@/domain';
import { paths } from '@/lib/routes';

import { ParentPostCard } from './ParentPostCard';

/**
 * One parents' post on its own (`/parents?post=<id>`) with its comments (the follow-up of M2h and
 * M2g, 20260101985010). The comment form speaks to each reader in their own voice ("вие" for
 * parents); a post that is not published shows no comment section, as the server says.
 */
export function ParentPostDetail({ id }: { id: ID }) {
  const { t } = useTranslation();
  const query = useParentPost(id);

  return (
    <section aria-labelledby="parent-post-title" className="flex flex-col gap-4">
      <Button asChild variant="ghost" className="self-start">
        <Link to={paths.parents()}>
          <ArrowLeftIcon aria-hidden="true" />
          {t('parents.post.back')}
        </Link>
      </Button>
      <h2 id="parent-post-title" className="sr-only">
        {t('parents.post.title')}
      </h2>
      {query.isPending ? (
        <ListSkeleton rows={1} />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <>
          <ParentPostCard post={query.data} showStatus={query.data.status !== 'published'} />
          {query.data.status === 'published' ? (
            <CommentSection subjectType="parent_post" subjectId={query.data.id} headingLevel={3} />
          ) : null}
        </>
      )}
    </section>
  );
}
