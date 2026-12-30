import { notFound } from 'next/navigation';
import { cache } from 'react';

import { Hero } from '@web/components/blocks/Hero';
import { Prose } from '@web/components/blocks/Prose';
import { Section } from '@web/components/blocks/Section';
import { PlainText } from '@web/components/data/PlainText';
import { SectionLink } from '@web/components/data/SectionLink';
import { Unavailable } from '@web/components/data/Unavailable';
import { dictionary } from '@web/i18n';
import { pageLang } from '@web/lib/pageLang';
import { publicData } from '@web/lib/publicData';
import { audienceName, formatDate, localized, SLUG } from '@web/lib/publicFormat';
import { href } from '@web/lib/routes';
import { pageMetadata } from '@web/lib/seo';

type Props = PageProps<'/[lang]/news/[slug]'>;

/** One read for the metadata and the page of a request; nothing is kept for the next one. */
const readPost = cache((slug: string) => publicData().post(slug));

/** The news item of this address: `null` when it cannot be read; a 404 when there is none. */
async function postOf(slug: string) {
  if (!SLUG.test(slug)) notFound();
  const result = await readPost(slug);
  if (!result.ok) return null;
  if (!result.data) notFound();
  return result.data;
}

export async function generateMetadata({ params }: Props) {
  const lang = await pageLang(params);
  const { slug } = await params;
  const post = await postOf(slug);
  return pageMetadata(lang, `/news/${slug}`, {
    title: post ? localized(lang, post, 'title') : dictionary(lang).news.title,
    description: post ? localized(lang, post, 'summary') : undefined,
  });
}

/** Title, date, audience and text. No author and no picture. */
export default async function Page({ params }: Props) {
  const lang = await pageLang(params);
  const { slug } = await params;
  const t = dictionary(lang).news;
  const post = await postOf(slug);
  if (!post)
    return (
      <>
        <Hero title={t.title} />
        <Section>
          <Unavailable lang={lang} />
        </Section>
      </>
    );

  const chapters = await publicData().chapters();
  return (
    <>
      <Hero
        title={localized(lang, post, 'title')}
        lead={
          <>
            <time dateTime={post.published_at}>{formatDate(lang, post.published_at)}</time>
            {` · ${audienceName(lang, post, chapters.ok ? chapters.data : [])}`}
          </>
        }
      />
      <Section>
        <Prose>
          <PlainText text={localized(lang, post, 'body')} />
        </Prose>
        <SectionLink href={href(lang, '/news')}>{t.all}</SectionLink>
      </Section>
    </>
  );
}
