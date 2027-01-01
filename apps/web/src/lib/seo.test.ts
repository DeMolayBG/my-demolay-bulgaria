import { afterEach, describe, expect, it, vi } from 'vitest';

import robots from '@web/app/robots';
import sitemap from '@web/app/sitemap';

import config from '../../next.config';

import type { PublicData } from './publicData.types';
import { href, LANGS, WEB_ROUTES } from './routes';
import { organizationData, pageMetadata, siteMetadata } from './seo';

const data = vi.hoisted((): { current: unknown } => ({ current: undefined }));
vi.mock('@web/lib/publicData', () => ({ publicData: () => data.current }));

const SITE = 'https://site.example';

function reading(fails: boolean): Pick<PublicData, 'chapters' | 'posts'> {
  const failed = Promise.resolve({ ok: false } as const);
  return {
    chapters: () =>
      fails ? failed : Promise.resolve({ ok: true, data: [{ slug: 'sofia' }] as never }),
    posts: ({ page }) =>
      fails
        ? failed
        : Promise.resolve({
            ok: true,
            data: { items: [{ public_slug: `post-${page}` }] as never, total: 2 },
          }),
  };
}

afterEach(() => vi.unstubAllEnvs());

describe('indexing', () => {
  it('is off unless SITE_INDEXABLE is true', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', SITE);
    for (const value of ['', 'false']) {
      vi.stubEnv('SITE_INDEXABLE', value || undefined);
      expect(siteMetadata('bg').robots).toEqual({ index: false, follow: false });
      expect(robots()).toEqual({ rules: { userAgent: '*', disallow: '/' } });
    }
  });

  it('is on when it is true', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', SITE);
    vi.stubEnv('SITE_INDEXABLE', 'true');
    expect(siteMetadata('en').robots).toEqual({ index: true, follow: true });
    expect(robots()).toEqual({
      rules: { userAgent: '*', allow: '/' },
      sitemap: `${SITE}/sitemap.xml`,
    });
  });
});

describe('page metadata', () => {
  it('has a canonical address, both languages with Bulgarian as default, and a share image', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', SITE);
    const meta = pageMetadata('en', '/about', { title: 'About us', description: 'Text' });
    expect(meta.title).toBe('About us');
    expect(meta.description).toBe('Text');
    expect(meta.alternates).toEqual({
      canonical: `${SITE}/en/about`,
      languages: {
        bg: `${SITE}/bg/about`,
        en: `${SITE}/en/about`,
        'x-default': `${SITE}/bg/about`,
      },
    });
    expect(meta.openGraph).toMatchObject({ images: [{ url: `${SITE}/share-en.png` }] });
    expect(pageMetadata('bg', '/').title).toBeUndefined();
  });

  it.each(LANGS)('describes the organisation in %s without an address to collect', (lang) => {
    const organization = organizationData(lang);
    expect(organization['@type']).toBe('Organization');
    expect(organization.sameAs).toEqual(['https://www.facebook.com/demolaybulgaria/']);
    expect(JSON.stringify(organization)).not.toMatch(/email|telephone|[\w.]+@\w+/);
  });
});

describe('sitemap', () => {
  it('lists every page, chapter and news item in both languages', async () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', SITE);
    data.current = reading(false);
    const entries = await sitemap();
    const paths = [...WEB_ROUTES, '/chapters/sofia', '/news/post-1', '/news/post-2'] as const;
    expect(entries.map((entry) => entry.url).sort()).toEqual(
      paths.flatMap((path) => LANGS.map((lang) => `${SITE}${href(lang, path)}`)).sort(),
    );
    expect(entries[0]?.alternates?.languages).toHaveProperty('x-default', `${SITE}/bg`);
  });

  it('keeps the fixed pages when the database does not answer', async () => {
    data.current = reading(true);
    expect(await sitemap()).toHaveLength(WEB_ROUTES.length * LANGS.length);
  });
});

describe('security headers', () => {
  it('match the member app', async () => {
    const [rule] = await config.headers!();
    const own = Object.fromEntries(rule!.headers.map((h) => [h.key, h.value]));
    const member = (await import('../../../member/vercel.json')).default.headers.find(
      (entry) => entry.source === '/(.*)',
    )!.headers;
    // The policy is per request (src/proxy.ts); indexing is SITE_INDEXABLE.
    const expected = Object.fromEntries(
      member
        .filter((h) => !['Content-Security-Policy', 'X-Robots-Tag'].includes(h.key))
        .map((h) => [h.key, h.value]),
    );
    expect(own).toEqual(expected);
  });
});
