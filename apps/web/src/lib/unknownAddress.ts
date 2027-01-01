import { isAnalyticsAddress } from './analytics';
import { DEFAULT_LANG, isLang, type Lang, WEB_ROUTES } from './routes';

/** Addresses that are files, not pages: src/app's metadata files and public/. */
const FILES = ['/robots.txt', '/sitemap.xml', '/icon.png', '/apple-icon.png'];

/**
 * The language to answer 404 in when no page has this address, or `null` when one may. Whether a
 * chapter or a news item exists is for its page to say.
 */
export function unknownAddress(pathname: string): Lang | null {
  if (FILES.includes(pathname) || /^\/share-(bg|en)\.png$/.test(pathname)) return null;
  if (isAnalyticsAddress(pathname)) return null;
  const [, first = '', ...rest] = pathname.replace(/\/+$/, '').split('/');
  if (!isLang(first)) return DEFAULT_LANG;
  const path = `/${rest.join('/')}`;
  const known =
    (WEB_ROUTES as readonly string[]).includes(path) || /^\/(chapters|news)\/[^/]+$/.test(path);
  return known ? null : first;
}
