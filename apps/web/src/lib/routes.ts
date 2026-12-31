/** Languages and pages of the site. The path after the language is the same in both languages. */
export const LANGS = ['bg', 'en'] as const;
export type Lang = (typeof LANGS)[number];
/** Bulgarian is the default (owner, 2026-12-28). */
export const DEFAULT_LANG: Lang = 'bg';

export function isLang(value: string): value is Lang {
  return (LANGS as readonly string[]).includes(value);
}

/** Every page with a fixed address. `/chapters/{slug}` and `/news/{slug}` come from the database. */
export const WEB_ROUTES = [
  '/',
  '/about',
  '/programmes',
  '/chapters',
  '/news',
  '/events',
  '/charity',
  '/donate',
  '/parents',
  '/join',
  '/privacy',
] as const;
export type WebRoute = (typeof WEB_ROUTES)[number];

/** The address of a page in one language: `href('bg', '/')` is `/bg`, `href('en', '/news')` is `/en/news`. */
export function href(
  lang: Lang,
  path: WebRoute | `/chapters/${string}` | `/news/${string}`,
): string {
  return path === '/' ? `/${lang}` : `/${lang}${path}`;
}
