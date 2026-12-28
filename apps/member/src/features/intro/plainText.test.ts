import { describe, expect, it } from 'vitest';

import { plainTextBlocks } from './plainText';

describe('plainTextBlocks', () => {
  it('turns "- " lines into lists and joins the other lines into paragraphs', () => {
    expect(plainTextBlocks('Intro line\nsame paragraph\n- one\n- two\n\nAfter.\n• three')).toEqual([
      { kind: 'p', text: 'Intro line same paragraph' },
      { kind: 'ul', items: ['one', 'two'] },
      { kind: 'p', text: 'After.' },
      { kind: 'ul', items: ['three'] },
    ]);
  });

  it('keeps markup as text', () => {
    expect(plainTextBlocks('<b>x</b>')).toEqual([{ kind: 'p', text: '<b>x</b>' }]);
  });
});
