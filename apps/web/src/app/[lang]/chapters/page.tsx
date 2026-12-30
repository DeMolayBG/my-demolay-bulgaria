import { Hero } from '@web/components/blocks/Hero';
import { Section } from '@web/components/blocks/Section';
import { ChapterCards } from '@web/components/data/ChapterCards';
import { Unavailable } from '@web/components/data/Unavailable';
import { dictionary } from '@web/i18n';
import { pageLang } from '@web/lib/pageLang';
import { publicData } from '@web/lib/publicData';
import { pageMetadata } from '@web/lib/seo';

export async function generateMetadata({ params }: PageProps<'/[lang]/chapters'>) {
  const lang = await pageLang(params);
  const t = dictionary(lang).chapters;
  return pageMetadata(lang, '/chapters', { title: t.title, description: t.lead });
}

export default async function Page({ params }: PageProps<'/[lang]/chapters'>) {
  const lang = await pageLang(params);
  const t = dictionary(lang).chapters;
  const chapters = await publicData().chapters();
  return (
    <>
      <Hero title={t.title} lead={t.lead} />
      <Section tone="paper">
        {!chapters.ok ? (
          <Unavailable lang={lang} />
        ) : chapters.data.length === 0 ? (
          <p>{t.none}</p>
        ) : (
          <ChapterCards lang={lang} chapters={chapters.data} headingLevel={2} />
        )}
      </Section>
    </>
  );
}
