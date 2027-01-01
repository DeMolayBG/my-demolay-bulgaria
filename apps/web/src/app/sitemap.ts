import type { MetadataRoute } from 'next';

import { publicData } from '@web/lib/publicData';
import { href, LANGS, WEB_ROUTES } from '@web/lib/routes';
import { absoluteUrl, languageAlternates, type PagePath } from '@web/lib/seo';

/** Built on each request, so something withdrawn leaves the sitemap at once. */
export const dynamic = 'force-dynamic';

const PER_PAGE = 100;
/** A stop for a wrong `total`; the protocol's own limit is 50,000 addresses. */
const MAX_PAGES = 100;

async function chapterPaths(): Promise<PagePath[]> {
  const result = await publicData().chapters();
  return result.ok ? result.data.map((chapter) => `/chapters/${chapter.slug}` as const) : [];
}

async function newsPaths(): Promise<PagePath[]> {
  const paths: PagePath[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const result = await publicData().posts({ page, perPage: PER_PAGE });
    if (!result.ok || result.data.items.length === 0) break;
    paths.push(...result.data.items.map((post) => `/news/${post.public_slug}` as const));
    if (paths.length >= result.data.total) break;
  }
  return paths;
}

/** Every page in both languages, with every chapter and news item. A failed read leaves those out. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [chapters, news] = await Promise.all([chapterPaths(), newsPaths()]);
  return [...WEB_ROUTES, ...chapters, ...news].flatMap((path) =>
    LANGS.map((lang) => ({
      url: absoluteUrl(href(lang, path)),
      alternates: { languages: languageAlternates(path) },
    })),
  );
}
