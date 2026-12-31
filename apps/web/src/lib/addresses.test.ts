import { describe, expect, it } from 'vitest';

import { languagePath } from './languagePath';
import { href, LANGS, WEB_ROUTES } from './routes';
import { unknownAddress } from './unknownAddress';

describe('the same page in the other language', () => {
  it('swaps the language and keeps the rest', () => {
    expect(languagePath('/bg', 'en')).toBe('/en');
    expect(languagePath('/en/chapters/sofia', 'bg')).toBe('/bg/chapters/sofia');
    expect(languagePath('/de/about', 'en')).toBe('/en/about');
    expect(languagePath('/nothing', 'en')).toBe('/en');
  });
});

describe('addresses no page has', () => {
  it('lets every page and file through', () => {
    for (const lang of LANGS)
      for (const route of WEB_ROUTES) expect(unknownAddress(href(lang, route)), route).toBeNull();
    for (const path of [
      '/bg/news/first-post',
      '/en/chapters/sofia',
      '/bg/about/',
      '/robots.txt',
      '/sitemap.xml',
      '/icon.png',
      '/apple-icon.png',
      '/share-bg.png',
      '/share-en.png',
    ])
      expect(unknownAddress(path), path).toBeNull();
  });

  it.each([
    ['/de', 'bg'],
    ['/de/about', 'bg'],
    ['/nothing', 'bg'],
    ['/favicon.ico', 'bg'],
    ['/bg/nothing', 'bg'],
    ['/en/nothing/else', 'en'],
    ['/en/news/a/b', 'en'],
    ['/en/missing', 'en'],
  ])('%s is answered in %s', (path, lang) => {
    expect(unknownAddress(path)).toBe(lang);
  });
});
