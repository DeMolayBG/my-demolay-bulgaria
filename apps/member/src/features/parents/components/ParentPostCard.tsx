import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { PlainTextBody } from '@/components/common/PlainTextBody';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import type { ParentPost } from '@/domain';
import { useFormatters, useLocalized } from '@/i18n/public';

import { postKindLabelKey, postStatusLabelKey } from '../parentsView';

const STATUS_VARIANT = {
  pending: 'warning',
  published: 'success',
  rejected: 'destructive',
  withdrawn: 'neutral',
} as const;

export interface ParentPostCardProps {
  post: ParentPost;
  /** Shows the status badge (My posts, the queue); the feed shows only published posts. */
  showStatus?: boolean;
  /** The line under the title; the author and date by default. */
  meta?: ReactNode;
  children?: ReactNode;
}

/**
 * One parents' post (M2g.9): the kind, the title, the plain text with its line breaks (links are not
 * made clickable), and the author's display name with the date.
 */
export function ParentPostCard({ post, showStatus = false, meta, children }: ParentPostCardProps) {
  const { t } = useTranslation();
  const { text } = useLocalized();
  const fmt = useFormatters();
  return (
    <Card>
      <CardContent className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="info">{t(postKindLabelKey(post.kind))}</Badge>
          {showStatus ? (
            <Badge variant={STATUS_VARIANT[post.status]}>
              {t(postStatusLabelKey(post.status))}
            </Badge>
          ) : null}
        </div>
        <h3 className="font-semibold break-words">{post.title}</h3>
        <p className="text-sm text-muted-foreground">
          {meta ??
            t('parents.feed.by', {
              name: text(post.authorName),
              date: fmt.date(post.publishedAt ?? post.createdAt),
            })}
        </p>
        <PlainTextBody text={post.body} className="text-sm break-words" />
        {children}
      </CardContent>
    </Card>
  );
}
