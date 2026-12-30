import type { Lang } from '@web/lib/routes';

import bg from './bg.json';
import en from './en.json';

/** Interface texts. Each item adds keys only to its own section; `i18n.test.ts` compares the two files. */
export type Dictionary = typeof bg;
const DICTIONARIES: Record<Lang, Dictionary> = { bg, en };

export function dictionary(lang: Lang): Dictionary {
  return DICTIONARIES[lang];
}
