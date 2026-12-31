import { actionClass } from '@web/components/blocks/ActionLink';
import { Hero } from '@web/components/blocks/Hero';
import { Section } from '@web/components/blocks/Section';
import { PostCards } from '@web/components/data/PostCards';
import { Unavailable } from '@web/components/data/Unavailable';
import { dictionary } from '@web/i18n';
import { pageLang } from '@web/lib/pageLang';
import { publicData } from '@web/lib/publicData';
import { fill } from '@web/lib/publicFormat';
import { href, type Lang } from '@web/lib/routes';
import { pageMetadata } from '@web/lib/seo';

const PER_PAGE = 12;

type Props = PageProps<'/[lang]/news'>;

/** `?page=2`; anything that is not a page number is the first page. */
function pageNumber(value: string | string[] | undefined): number {
  return typeof value === 'string' && /^[1-9]\d{0,4}$/.test(value) ? Number(value) : 1;
}

export async function generateMetadata({ params }: Props) {
  const lang = await pageLang(params);
  const t = dictionary(lang).news;
  return pageMetadata(lang, '/news', { title: t.title, description: t.lead });
}

export default async function Page({ params, searchParams }: Props) {
  const lang = await pageLang(params);
  const t = dictionary(lang).news;
  const page = pageNumber((await searchParams).page);
  const data = publicData();
  const [posts, chapters] = await Promise.all([
    data.posts({ page, perPage: PER_PAGE }),
    data.chapters(),
  ]);
  return (
    <>
      <Hero title={t.title} lead={t.lead} />
      <Section tone="paper">
        {!posts.ok ? (
          <Unavailable lang={lang} />
        ) : posts.data.items.length === 0 ? (
          <>
            <p>{posts.data.total === 0 ? t.none : t.noneOnPage}</p>
            {posts.data.total > 0 ? (
              <p className="mt-4">
                <a href={href(lang, '/news')} className={actionClass('secondary')}>
                  {t.firstPage}
                </a>
              </p>
            ) : null}
          </>
        ) : (
          <>
            <PostCards
              lang={lang}
              posts={posts.data.items}
              chapters={chapters.ok ? chapters.data : []}
              headingLevel={2}
            />
            <Pages lang={lang} page={page} pages={Math.ceil(posts.data.total / PER_PAGE)} />
          </>
        )}
      </Section>
    </>
  );
}

function Pages({ lang, page, pages }: { lang: Lang; page: number; pages: number }) {
  if (pages <= 1) return null;
  const t = dictionary(lang).news;
  const address = (n: number) => `${href(lang, '/news')}${n > 1 ? `?page=${n}` : ''}`;
  return (
    <nav aria-label={t.pagesLabel} className="mt-8 flex flex-wrap items-center gap-4">
      {page > 1 ? (
        <a href={address(page - 1)} rel="prev" className={actionClass('secondary')}>
          {t.newer}
        </a>
      ) : null}
      <p>{fill(t.pageOf, { page, pages })}</p>
      {page < pages ? (
        <a href={address(page + 1)} rel="next" className={actionClass('secondary')}>
          {t.older}
        </a>
      ) : null}
    </nav>
  );
}
