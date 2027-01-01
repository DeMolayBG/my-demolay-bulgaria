import { existsSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { href, isLang, WEB_ROUTES } from './routes';

describe('routes', () => {
  it('builds addresses in both languages', () => {
    expect(href('bg', '/')).toBe('/bg');
    expect(href('en', '/news/first-post')).toBe('/en/news/first-post');
    expect(isLang('de')).toBe(false);
  });

  it.each(WEB_ROUTES)('%s has a page file', (route) => {
    const file = path.join(import.meta.dirname, '../app/[lang]', route, 'page.tsx');
    expect(existsSync(file)).toBe(true);
  });
});
