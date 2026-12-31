import type { PublicChapterRow, PublicPostRow } from '@db/contracts/publicSite';

import { Card, CardGrid } from '@web/components/blocks/CardGrid';
import { audienceName, formatDate, localized } from '@web/lib/publicFormat';
import { href, type Lang } from '@web/lib/routes';

export function PostCards({
  lang,
  posts,
  chapters,
  headingLevel = 3,
}: {
  lang: Lang;
  posts: PublicPostRow[];
  /** For the names of the chapters that news is for. */
  chapters: PublicChapterRow[];
  headingLevel?: 2 | 3;
}) {
  return (
    <CardGrid columns={3}>
      {posts.map((post) => (
        <Card
          key={post.id}
          title={localized(lang, post, 'title')}
          href={href(lang, `/news/${post.public_slug}`)}
          headingLevel={headingLevel}
          meta={
            <>
              <time dateTime={post.published_at}>{formatDate(lang, post.published_at)}</time>
              {` · ${audienceName(lang, post, chapters)}`}
            </>
          }
        >
          <p>{localized(lang, post, 'summary')}</p>
        </Card>
      ))}
    </CardGrid>
  );
}
