import type { PublicChapterRow } from '@db/contracts/publicSite';

import { Card, CardGrid } from '@web/components/blocks/CardGrid';
import { byCity, localized } from '@web/lib/publicFormat';
import { href, type Lang } from '@web/lib/routes';

export function ChapterCards({
  lang,
  chapters,
  headingLevel = 3,
}: {
  lang: Lang;
  chapters: PublicChapterRow[];
  headingLevel?: 2 | 3;
}) {
  return (
    <CardGrid columns={3}>
      {byCity(lang, chapters).map((chapter) => (
        <Card
          key={chapter.id}
          title={localized(lang, chapter, 'city')}
          meta={localized(lang, chapter, 'name')}
          href={href(lang, `/chapters/${chapter.slug}`)}
          headingLevel={headingLevel}
        />
      ))}
    </CardGrid>
  );
}
