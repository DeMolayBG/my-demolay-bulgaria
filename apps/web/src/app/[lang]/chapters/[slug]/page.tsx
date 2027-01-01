import { notFound } from 'next/navigation';
import { cache } from 'react';

import { CallToAction } from '@web/components/blocks/CallToAction';
import { Hero } from '@web/components/blocks/Hero';
import { Prose } from '@web/components/blocks/Prose';
import { Section } from '@web/components/blocks/Section';
import { PlainText } from '@web/components/data/PlainText';
import { PostCards } from '@web/components/data/PostCards';
import { Unavailable } from '@web/components/data/Unavailable';
import { dictionary } from '@web/i18n';
import { pageLang } from '@web/lib/pageLang';
import { publicData } from '@web/lib/publicData';
import { fill, localized, SLUG } from '@web/lib/publicFormat';
import { href } from '@web/lib/routes';
import { pageMetadata } from '@web/lib/seo';

type Props = PageProps<'/[lang]/chapters/[slug]'>;

/** One read for the metadata and the page of a request. */
const readChapter = cache((slug: string) => publicData().chapter(slug));

/** The chapter of this address: `null` when it cannot be read; a 404 when there is none. */
async function chapterOf(slug: string) {
  if (!SLUG.test(slug)) notFound();
  const result = await readChapter(slug);
  if (!result.ok) return null;
  if (!result.data) notFound();
  return result.data;
}

export async function generateMetadata({ params }: Props) {
  const lang = await pageLang(params);
  const { slug } = await params;
  const chapter = await chapterOf(slug);
  const title = chapter ? localized(lang, chapter, 'name') : dictionary(lang).chapters.title;
  return pageMetadata(lang, `/chapters/${slug}`, { title });
}

/** No meeting place or time: they are for members only, and most members are minors. */
export default async function Page({ params }: Props) {
  const lang = await pageLang(params);
  const { slug } = await params;
  const t = dictionary(lang);
  const chapter = await chapterOf(slug);
  if (!chapter)
    return (
      <>
        <Hero title={t.chapters.title} />
        <Section>
          <Unavailable lang={lang} />
        </Section>
      </>
    );

  const news = await publicData().posts({ page: 1, perPage: 3, chapterId: chapter.id });
  // A description is optional per language: the other one stands in, marked as not translated.
  const own = localized(lang, chapter, 'description').trim();
  const other = lang === 'bg' ? 'en' : 'bg';
  const description = own || localized(other, chapter, 'description').trim();
  const year = chapter.founded_at?.slice(0, 4);

  return (
    <>
      <Hero title={localized(lang, chapter, 'name')} lead={localized(lang, chapter, 'city')} />
      {description || year ? (
        <Section>
          <Prose>
            {year ? <p className="font-bold">{fill(t.chapters.founded, { year })}</p> : null}
            {own ? (
              <PlainText text={own} />
            ) : description ? (
              <>
                <p className="text-sm text-muted-foreground">{t.chapters.notTranslated}</p>
                <div lang={other} className="mt-4">
                  <PlainText text={description} />
                </div>
              </>
            ) : null}
          </Prose>
        </Section>
      ) : null}
      {!news.ok || news.data.items.length > 0 ? (
        <Section title={t.chapters.news} tone="paper">
          {news.ok ? (
            <PostCards lang={lang} posts={news.data.items} chapters={[chapter]} />
          ) : (
            <Unavailable lang={lang} />
          )}
        </Section>
      ) : null}
      <CallToAction
        title={t.chapters.joinTitle}
        text={t.chapters.joinText}
        action={{ href: `${href(lang, '/join')}?chapter=${chapter.slug}`, label: t.nav.join }}
      />
    </>
  );
}
