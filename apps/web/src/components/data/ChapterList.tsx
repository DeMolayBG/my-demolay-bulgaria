import { Section } from '@web/components/blocks/Section';
import { dictionary } from '@web/i18n';
import { publicData } from '@web/lib/publicData';
import { href, type Lang } from '@web/lib/routes';

import { ChapterCards } from './ChapterCards';
import { SectionLink } from './SectionLink';
import { Unavailable } from './Unavailable';

/** The chapters by city, on the home page. Renders nothing when there is nothing to show. */
export async function ChapterList({ lang }: { lang: Lang }) {
  const chapters = await publicData().chapters();
  if (chapters.ok && chapters.data.length === 0) return null;
  const t = dictionary(lang).chapters;
  return (
    <Section title={t.homeTitle}>
      {chapters.ok ? (
        <>
          <ChapterCards lang={lang} chapters={chapters.data} />
          <SectionLink href={href(lang, '/chapters')}>{t.all}</SectionLink>
        </>
      ) : (
        <Unavailable lang={lang} />
      )}
    </Section>
  );
}
