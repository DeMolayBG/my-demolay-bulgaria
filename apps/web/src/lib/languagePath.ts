import { isLang, type Lang } from './routes';

/**
 * The address of the same page in another language: the path after the language is the same in both.
 * An address without a known language has no twin, so it leads to that language's home page.
 */
export function languagePath(pathname: string, lang: Lang, search = ''): string {
  const [, first = '', ...rest] = pathname.split('/');
  // An unknown two-letter language (`/de/about`) still names a page.
  if (!isLang(first) && !/^[a-z]{2}$/.test(first)) return `/${lang}`;
  const path = [lang, ...rest.filter(Boolean)].join('/');
  return `/${path}${search ? `?${search}` : ''}`;
}
