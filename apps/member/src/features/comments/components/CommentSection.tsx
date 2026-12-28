import { useTranslation } from 'react-i18next';

import { ErrorState } from '@/components/common/ErrorState';
import { Section } from '@/components/common/Section';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { errorMessageKey } from '@/data/errors';
import { useComments } from '@/data/hooks';
import type { CommentSubjectType, ID } from '@/domain';

import { mergeCommentPages, SECTION_HIDDEN_KEYS } from '../commentsView';
import { CommentForm } from './CommentForm';
import { CommentItem } from './CommentItem';

export interface CommentSectionProps {
  subjectType: CommentSubjectType;
  subjectId: ID;
  headingLevel?: 2 | 3;
}

/**
 * Comments under a post (M2h.8): flat, oldest first, "Show earlier comments" by cursor, and the form.
 * Offered only where the caller reads a published post: the server's notReadable / postNotPublished
 * answer removes the section.
 */
export function CommentSection({ subjectType, subjectId, headingLevel = 2 }: CommentSectionProps) {
  const { t } = useTranslation();
  const query = useComments(subjectType, subjectId);

  if (query.isError && SECTION_HIDDEN_KEYS.has(errorMessageKey(query.error).key)) return null;

  const first = query.data?.pages[0];
  const items = mergeCommentPages(query.data?.pages);
  const moderator = first?.canHide ?? false;

  return (
    <Section title={t('comments.title')} headingLevel={headingLevel} className="max-w-prose">
      {query.isPending ? (
        <div className="flex flex-col gap-2" aria-hidden="true">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      ) : query.isError ? (
        <ErrorState
          error={query.error}
          title={t('comments.loadFailed')}
          onRetry={() => void query.refetch()}
          isRetrying={query.isRefetching}
        />
      ) : (
        <>
          {query.hasNextPage ? (
            <Button
              variant="outline"
              className="min-h-11 self-start"
              onClick={() => void query.fetchNextPage()}
              disabled={query.isFetchingNextPage}
            >
              {query.isFetchingNextPage ? <Spinner aria-hidden="true" /> : null}
              {t('comments.loadMore')}
            </Button>
          ) : null}
          {items.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('comments.empty')}</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {items.map((comment) => (
                <li key={comment.id}>
                  <CommentItem comment={comment} moderator={moderator} />
                </li>
              ))}
            </ul>
          )}
          {first?.canComment ? (
            <CommentForm subjectType={subjectType} subjectId={subjectId} />
          ) : null}
        </>
      )}
    </Section>
  );
}
