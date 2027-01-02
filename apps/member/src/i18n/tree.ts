/** A nested translation tree as stored in the JSON files. */
export interface TranslationTree {
  [key: string]: string | TranslationTree;
}

function isTree(value: unknown): value is TranslationTree {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Deep-merges `source` into a copy of `target`. Leaves in `source` win. */
export function deepMerge(target: TranslationTree, source: TranslationTree): TranslationTree {
  const out: TranslationTree = { ...target };
  for (const [key, value] of Object.entries(source)) {
    const existing = out[key];
    out[key] = isTree(existing) && isTree(value) ? deepMerge(existing, value) : value;
  }
  return out;
}

/**
 * One language's final tree: the central file, then its fragments in file-name order (the order
 * `buildResources` in resources.ts uses, so the parity tests check exactly what the app loads).
 */
export function mergeLocale(
  central: TranslationTree,
  fragments: Record<string, TranslationTree>,
): TranslationTree {
  return Object.entries(fragments)
    .sort(([a], [b]) => a.localeCompare(b))
    .reduce<TranslationTree>((acc, [, tree]) => deepMerge(acc, tree), deepMerge({}, central));
}
