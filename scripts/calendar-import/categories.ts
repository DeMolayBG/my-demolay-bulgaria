import { readFileSync } from 'node:fs';
import path from 'node:path';

import { CATEGORIES, type Category } from './types.ts';

/** keyword stems per category (`categories.json`, committed). */
export type CategoryMap = Partial<Record<Category, string[]>>;

export function readCategoryMap(): CategoryMap {
  return JSON.parse(
    readFileSync(path.join(import.meta.dirname, 'categories.json'), 'utf8'),
  ) as CategoryMap;
}

export type CategoryResult =
  { category: Category; match: 'one' } | { category: 'meeting'; match: 'none' | 'ambiguous' };

/**
 * The category of an event title (M2h.5 rule 5). One matching category wins; none gives `meeting` and is listed; two or
 * more are never guessed between: `meeting`, listed as ambiguous. An explicit meeting stem counts like any other.
 */
export function categorize(title: string, map: CategoryMap): CategoryResult {
  const text = title.toLowerCase();
  const hits = CATEGORIES.filter((c) =>
    (map[c] ?? []).some((stem) => text.includes(stem.toLowerCase())),
  );
  if (hits.length === 1) return { category: hits[0] as Category, match: 'one' };
  return { category: 'meeting', match: hits.length === 0 ? 'none' : 'ambiguous' };
}
