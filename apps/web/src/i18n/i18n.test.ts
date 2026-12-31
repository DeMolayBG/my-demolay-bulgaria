import { describe, expect, it } from 'vitest';

import bg from './bg.json';
import en from './en.json';

function entries(tree: object, prefix = ''): [string, unknown][] {
  return Object.entries(tree).flatMap(([key, value]) =>
    value !== null && typeof value === 'object'
      ? entries(value as object, `${prefix}${key}.`)
      : [[prefix + key, value] as [string, unknown]],
  );
}

describe('interface texts', () => {
  it('has the same keys in Bulgarian and English', () => {
    const keys = (tree: object) =>
      entries(tree)
        .map(([key]) => key)
        .sort();
    expect(keys(bg)).toEqual(keys(en));
  });

  it('has no empty text', () => {
    for (const [key, value] of [...entries(bg), ...entries(en)])
      expect(typeof value === 'string' && value.trim() !== '', key).toBe(true);
  });
});
