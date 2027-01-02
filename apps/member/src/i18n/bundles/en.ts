import en from '../en.json';
import { mergeLocale, type TranslationTree } from '../tree';

/**
 * The English strings (central file + fragments), in a chunk of their own that src/i18n/index.ts
 * loads only when English is chosen (or in the background after the first screen).
 */
const fragments = import.meta.glob<TranslationTree>('../fragments/*.en.json', {
  eager: true,
  import: 'default',
});

export default mergeLocale(en, fragments);
