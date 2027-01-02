import bg from '../bg.json';
import { mergeLocale, type TranslationTree } from '../tree';

/**
 * The Bulgarian strings (central file + fragments), in a chunk of their own. Bulgarian is the default
 * language, so src/i18n/index.ts imports it statically and it ships with the first screen; English
 * loads on demand (bundles/en.ts). Each bundle globs only its own language's fragments.
 */
const fragments = import.meta.glob<TranslationTree>('../fragments/*.bg.json', {
  eager: true,
  import: 'default',
});

export default mergeLocale(bg, fragments);
