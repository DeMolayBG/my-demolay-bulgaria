import { describe, expect, it } from 'vitest';

import {
  CONTENT_PAGES,
  contentSection,
  loadContent,
  parseContent,
  unsourcedFigures,
} from './content';
import { LANGS } from './routes';

const file = (body: string, sources = ['12 | the brief'], head = '') =>
  `---
title: Title
description: Description
status: draft
reviewedOn: 2026-12-30
${head}sources:
${sources.map((s) => `  - ${s}`).join('\n')}
---
${body}`;

describe('the content loader', () => {
  it('reads the lead, sections, items, lists and links', () => {
    const content = parseContent(
      file(`
Lead line one
and two.

## Join {#join}

Read [the form](/en/join) first.

- one
- two

### Step

Do it.
`),
      'x.md',
    );
    expect(content.lead).toEqual([{ kind: 'paragraph', text: ['Lead line one and two.'] }]);
    const join = contentSection(content, 'join');
    expect(join.blocks).toEqual([
      { kind: 'paragraph', text: ['Read ', { text: 'the form', href: '/en/join' }, ' first.'] },
      { kind: 'list', items: [['one'], ['two']] },
    ]);
    expect(join.items).toEqual([
      { title: 'Step', blocks: [{ kind: 'paragraph', text: ['Do it.'] }] },
    ]);
    expect(() => contentSection(content, 'nothing')).toThrow('nothing');
  });

  it.each([
    ['no front matter', 'Text'],
    ['a missing key', file('').replace('status: draft\n', '')],
    ['an unknown status', file('').replace('draft', 'final')],
    ['a section without an id', file('## Title')],
    ['a section twice', file('## A {#a}\n\n## B {#a}')],
    ['an item outside a section', file('### Item')],
    ['a script link', file('[x](javascript:alert)')],
    ['a link to another host without https', file('[x](//example.org)')],
  ])('refuses %s', (_name, text) => {
    expect(() => parseContent(text, 'x.md')).toThrow('x.md');
  });

  it('keeps HTML as text', () => {
    const content = parseContent(file('<b>bold</b>'), 'x.md');
    expect(content.lead).toEqual([{ kind: 'paragraph', text: ['<b>bold</b>'] }]);
  });

  it('finds figures without a source and pending ones', () => {
    const content = parseContent(
      file(
        'Aged 12, since 1919, 20 000 given and 20,000 again, [a link](/bg/2030).',
        ['12 | the brief', '20000 | pending'],
        '',
      ),
      'x.md',
    );
    expect(unsourcedFigures(content)).toEqual({ missing: ['1919'], pending: ['20000'] });
  });

  it.each(CONTENT_PAGES.flatMap((page) => LANGS.map((lang) => [page, lang] as const)))(
    'loads %s in %s as a draft with every figure listed',
    (page, lang) => {
      const content = loadContent(page, lang);
      expect(content.status).toBe('draft');
      expect(unsourcedFigures(content).missing).toEqual([]);
    },
  );
});
