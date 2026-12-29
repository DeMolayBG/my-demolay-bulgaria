import { describe, expect, it } from 'vitest';

import { ideasFromText } from './obligatoryGuide';

describe('ideasFromText', () => {
  it('keeps one trimmed idea per line and drops empty lines', () => {
    expect(ideasFromText(' One \n\n  Two\n')).toEqual(['One', 'Two']);
    expect(ideasFromText('')).toEqual([]);
  });
});
