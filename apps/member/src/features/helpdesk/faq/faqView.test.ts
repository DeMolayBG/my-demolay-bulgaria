import { describe, expect, it } from 'vitest';

import type { FaqItem } from '@/domain';

import {
  answerSegments,
  faqEditSchema,
  filterFaq,
  moveId,
  parseFaqQuery,
  withFaqQuery,
} from './faqView';

const item = (id: string, en: string, bg: string): FaqItem => ({
  id,
  position: 1,
  question: { en, bg },
  answer: { en: 'Answer', bg: 'Отговор' },
  published: true,
  updatedAt: '2026-12-01T00:00:00.000Z',
});

describe('faqView', () => {
  it('reads and writes q and view beside other keys', () => {
    expect(parseFaqQuery(new URLSearchParams('q=pass&view=faq-admin'))).toEqual({
      q: 'pass',
      admin: true,
    });
    const next = withFaqQuery(new URLSearchParams('ticket=tk-1&q=old'), { q: '', admin: true });
    expect(next.toString()).toBe('ticket=tk-1&view=faq-admin');
  });

  it('filters in the page language, every word, ignoring case and accents', () => {
    const items = [
      item('a', 'I forgot my password', 'Забравих паролата'),
      item('b', 'Dues', 'Внос'),
    ];
    expect(filterFaq(items, 'PASSWORD forgot', 'en').map((i) => i.id)).toEqual(['a']);
    expect(filterFaq(items, 'парола', 'bg').map((i) => i.id)).toEqual(['a']);
    expect(filterFaq(items, 'парола', 'en')).toEqual([]);
    expect(filterFaq(items, '  ', 'en')).toHaveLength(2);
  });

  it('moves an id one step and never past the ends', () => {
    expect(moveId(['a', 'b', 'c'], 1, -1)).toEqual(['b', 'a', 'c']);
    expect(moveId(['a', 'b', 'c'], 2, 1)).toEqual(['a', 'b', 'c']);
  });

  it('splits the support address out as a link segment', () => {
    expect(answerSegments('Write to x@example.org.', 'x@example.org')).toEqual([
      { kind: 'text', text: 'Write to ' },
      { kind: 'email', text: 'x@example.org' },
      { kind: 'text', text: '.' },
    ]);
    expect(answerSegments('No address', '')).toEqual([{ kind: 'text', text: 'No address' }]);
  });

  it('requires both languages', () => {
    const ok = {
      questionBg: 'Въпрос?',
      questionEn: 'Question?',
      answerBg: 'Отговор',
      answerEn: 'Answer',
      published: true,
    };
    expect(faqEditSchema.safeParse(ok).success).toBe(true);
    expect(faqEditSchema.safeParse({ ...ok, answerEn: '' }).success).toBe(false);
  });
});
