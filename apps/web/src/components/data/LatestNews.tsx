import { Section } from '@web/components/blocks/Section';
import { dictionary } from '@web/i18n';
import { publicData } from '@web/lib/publicData';
import { href, type Lang } from '@web/lib/routes';

import { PostCards } from './PostCards';
import { SectionLink } from './SectionLink';
import { Unavailable } from './Unavailable';

/** The three latest news items on the home page. Renders nothing when there is nothing to show. */
export async function LatestNews({ lang }: { lang: Lang }) {
  const data = publicData();
  const [posts, chapters] = await Promise.all([
    data.posts({ page: 1, perPage: 3 }),
    data.chapters(),
  ]);
  if (posts.ok && posts.data.items.length === 0) return null;
  const t = dictionary(lang).news;
  return (
    <Section title={t.homeTitle} tone="paper">
      {posts.ok ? (
        <>
          <PostCards
            lang={lang}
            posts={posts.data.items}
            chapters={chapters.ok ? chapters.data : []}
          />
          <SectionLink href={href(lang, '/news')}>{t.all}</SectionLink>
        </>
      ) : (
        <Unavailable lang={lang} />
      )}
    </Section>
  );
}
