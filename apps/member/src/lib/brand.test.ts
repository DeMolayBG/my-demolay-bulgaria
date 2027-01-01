import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

const PUBLIC = path.join(import.meta.dirname, '../../public');
const BRAND = path.join(import.meta.dirname, '../../../../packages/brand');

/** The member app serves its own copies (see packages/brand/README.md); this keeps them identical. */
describe('brand files', () => {
  it.each([
    ['brand', 'logos'],
    ['images', 'photos'],
  ])('public/%s holds the same files as packages/brand/%s', (own, shared) => {
    const names = readdirSync(path.join(BRAND, shared)).sort();
    expect(readdirSync(path.join(PUBLIC, own)).sort()).toEqual(names);
    for (const name of names) {
      const same = readFileSync(path.join(PUBLIC, own, name)).equals(
        readFileSync(path.join(BRAND, shared, name)),
      );
      expect(same, name).toBe(true);
    }
  });
});
