import type { ChapterNames } from './types.ts';

/** Latin letters that look like Cyrillic ones, mapped to Cyrillic so a mixed-script cell still matches exactly. */
const LOOKALIKES: Record<string, string> = {
  a: 'а',
  c: 'с',
  e: 'е',
  o: 'о',
  p: 'р',
  x: 'х',
  y: 'у',
  k: 'к',
  m: 'м',
  t: 'т',
  h: 'н',
  b: 'в',
};

/**
 * Normalises a chapter cell (M2h.5 rule 3): quote marks removed, `Св.`, `Свети`, `Света`, `Sveta` and `Saint` made equal,
 * case and extra spaces ignored, Latin look-alike letters read as Cyrillic. No fuzzy matching beyond this.
 */
export function normalizeChapter(text: string): string {
  return text
    .toLowerCase()
    .replace(/[„“”"«»'‘’]/g, ' ')
    .replace(/\./g, '. ')
    .replace(/(^|\s)(св\.?|свети|света|sv\.?|sveta|sveti|saint|st\.)(?=\s|$)/gu, '$1св ')
    .replace(/\./g, ' ')
    .replace(/[a-z]/g, (ch) => LOOKALIKES[ch] ?? ch)
    .replace(/\s+/g, ' ')
    .trim();
}

export type ChapterMatch =
  | { kind: 'chapter'; code: string }
  | { kind: 'national' }
  | { kind: 'empty' }
  | { kind: 'unknown' };

/** Builds the exact-match resolver from the names map (the committed one, or a fixture in tests). */
export function chapterResolver(names: ChapterNames): (cell: string) => ChapterMatch {
  const national = new Set(names.national.map(normalizeChapter));
  const byName = new Map<string, string>();
  for (const [code, aliases] of Object.entries(names.chapters)) {
    for (const alias of aliases) byName.set(normalizeChapter(alias), code);
  }
  return (cell) => {
    const key = normalizeChapter(cell);
    if (key === '') return { kind: 'empty' };
    if (national.has(key)) return { kind: 'national' };
    const code = byName.get(key);
    return code ? { kind: 'chapter', code } : { kind: 'unknown' };
  };
}
