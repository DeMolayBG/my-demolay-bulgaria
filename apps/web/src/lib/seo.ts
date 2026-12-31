import type { Metadata } from 'next';

import { FOUNDATION_RECEIPT_IDENTITY } from '@demolay-bg/domain/foundation';
import { dictionary } from '@web/i18n';

import { webEnv } from './env';
import { DEFAULT_LANG, href, type Lang, LANGS } from './routes';

export type PagePath = Parameters<typeof href>[1];

/** DeMolay International's public site (docs/DESIGN-SYSTEM.md §1). */
export const DI_SITE_URL = 'https://beademolay.org/';

/** The only social page the site links to (product owner, DECISIONS 2026-12-31). */
export const FACEBOOK_URL = 'https://www.facebook.com/demolaybulgaria/';

/** The share image of one language, in `public/` (made by scripts/make-share-images.mjs). */
export const SHARE_IMAGE = { width: 1200, height: 630 } as const;
export const shareImagePath = (lang: Lang) => `/share-${lang}.png`;

/** The full address of a path on this site. */
export function absoluteUrl(path: string): string {
  return `${webEnv().NEXT_PUBLIC_SITE_URL}${path}`;
}

/** The addresses of one page in every language; Bulgarian is the default one. */
export function languageAlternates(path: PagePath): Record<Lang | 'x-default', string> {
  const urls = Object.fromEntries(
    LANGS.map((lang) => [lang, absoluteUrl(href(lang, path))]),
  ) as Record<Lang, string>;
  return { ...urls, 'x-default': urls[DEFAULT_LANG] };
}

/** What every page shares: the title pattern, the default description and the robots rule. */
export function siteMetadata(lang: Lang): Metadata {
  const t = dictionary(lang);
  const indexable = webEnv().SITE_INDEXABLE;
  return {
    metadataBase: new URL(webEnv().NEXT_PUBLIC_SITE_URL),
    title: { default: t.common.siteName, template: `%s | ${t.common.siteName}` },
    description: t.common.description,
    robots: { index: indexable, follow: indexable },
    formatDetection: { telephone: false, email: false, address: false },
  };
}

/**
 * A page's own metadata: `export const generateMetadata = async ({ params }) =>
 * pageMetadata(await pageLang(params), '/about', { title, description })`. Leave `title` out on the
 * home page, which carries the site's name.
 */
export function pageMetadata(
  lang: Lang,
  path: PagePath,
  { title, description }: { title?: string; description?: string } = {},
): Metadata {
  const t = dictionary(lang);
  const text = description || t.common.description;
  const image = { url: absoluteUrl(shareImagePath(lang)), ...SHARE_IMAGE, alt: t.common.siteName };
  return {
    ...(title ? { title } : {}),
    description: text,
    alternates: { canonical: absoluteUrl(href(lang, path)), languages: languageAlternates(path) },
    openGraph: {
      type: 'website',
      siteName: t.common.siteName,
      title: title ?? t.common.siteName,
      description: text,
      url: absoluteUrl(href(lang, path)),
      locale: lang === 'bg' ? 'bg_BG' : 'en_GB',
      images: [image],
    },
    twitter: { card: 'summary_large_image' },
  };
}

/** schema.org `Organization`. No email address and no phone number (M5, Footer). */
export function organizationData(lang: Lang) {
  const t = dictionary(lang);
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: t.common.siteName,
    alternateName: dictionary(lang === 'bg' ? 'en' : 'bg').common.siteName,
    legalName: FOUNDATION_RECEIPT_IDENTITY.legalName,
    url: absoluteUrl(href(lang, '/')),
    logo: absoluteUrl(shareImagePath(lang)),
    description: t.common.description,
    sameAs: [FACEBOOK_URL],
    parentOrganization: {
      '@type': 'Organization',
      name: 'DeMolay International',
      url: DI_SITE_URL,
    },
  };
}
