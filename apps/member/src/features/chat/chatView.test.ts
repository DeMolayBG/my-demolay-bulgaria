import { describe, expect, it } from 'vitest';

import type { ChatMessage, ConversationSummary } from '@/domain';

import {
  canStartWith,
  filterConversations,
  linkify,
  mergeMessages,
  parseChatQuery,
  serializeChatQuery,
  validBody,
  type ChatParty,
} from './chatView';

const party = (patch: Partial<ChatParty>): ChatParty => ({
  userId: 'u',
  memberType: 'active',
  chapterId: 'ch-a',
  active: true,
  officeHolder: false,
  ...patch,
});

describe('chat query', () => {
  it('round-trips and drops defaults', () => {
    const state = parseChatQuery(new URLSearchParams('c=conv-1&new=1&view=groups'));
    expect(state).toEqual({ conversation: 'conv-1', newOpen: true, view: 'groups' });
    expect(serializeChatQuery(state).toString()).toBe('c=conv-1&new=1&view=groups');
    expect(serializeChatQuery(parseChatQuery(new URLSearchParams('view=bogus'))).toString()).toBe(
      '',
    );
  });

  it('filters people and groups', () => {
    const list = [
      { id: 'a', kind: 'direct' },
      { id: 'b', kind: 'chapter_group' },
      { id: 'c', kind: 'national_group' },
    ] as ConversationSummary[];
    expect(filterConversations(list, 'people').map((c) => c.id)).toEqual(['a']);
    expect(filterConversations(list, 'groups').map((c) => c.id)).toEqual(['b', 'c']);
    expect(filterConversations(list, 'all')).toHaveLength(3);
  });
});

describe('linkify', () => {
  it('links only http and https and leaves trailing punctuation out', () => {
    expect(linkify('See https://example.org/a?b=1. Thanks')).toEqual([
      { kind: 'text', text: 'See ' },
      { kind: 'link', text: 'https://example.org/a?b=1', href: 'https://example.org/a?b=1' },
      { kind: 'text', text: '. Thanks' },
    ]);
    expect(linkify('(http://example.org)')).toEqual([
      { kind: 'text', text: '(' },
      { kind: 'link', text: 'http://example.org', href: 'http://example.org' },
      { kind: 'text', text: ')' },
    ]);
  });

  it('never turns javascript:, data: or HTML into a link', () => {
    for (const text of [
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      '<a href="https://x">x</a>',
      'mailto:someone@example.org',
    ]) {
      const segments = linkify(text);
      expect(segments.filter((s) => s.kind === 'link' && !s.href.startsWith('http'))).toEqual([]);
      expect(segments.map((s) => s.text).join('')).toBe(text.replace(/"$/, '"'));
    }
    expect(linkify('javascript:alert(1)')).toEqual([{ kind: 'text', text: 'javascript:alert(1)' }]);
  });
});

describe('canStartWith (the rule table)', () => {
  it('R1: the same chapter', () => {
    expect(canStartWith(party({ userId: 'a' }), party({ userId: 'b' }))).toBe(true);
    expect(canStartWith(party({ userId: 'a' }), party({ userId: 'b', chapterId: 'ch-b' }))).toBe(
      false,
    );
  });

  it('R2 and R3: advisors and office holders, either way', () => {
    const other = party({ userId: 'b', chapterId: 'ch-b' });
    expect(canStartWith(party({ userId: 'a' }), { ...other, memberType: 'advisor' })).toBe(true);
    expect(canStartWith(party({ userId: 'a' }), { ...other, officeHolder: true })).toBe(true);
    expect(canStartWith(party({ userId: 'a', memberType: 'advisor' }), other)).toBe(true);
    expect(canStartWith(party({ userId: 'a', officeHolder: true }), other)).toBe(true);
  });

  it('R4 and R5: parents write only to their child chapter advisors; nobody starts with a parent', () => {
    const parent = party({ userId: 'p', memberType: 'parent', childChapterIds: ['ch-a'] });
    expect(canStartWith(parent, party({ userId: 'x', memberType: 'advisor' }))).toBe(true);
    expect(
      canStartWith(parent, party({ userId: 'x', memberType: 'advisor', chapterId: 'ch-b' })),
    ).toBe(false);
    expect(canStartWith(parent, party({ userId: 'x' }))).toBe(false);
    expect(canStartWith(parent, party({ userId: 'x', officeHolder: true }))).toBe(false);
    expect(canStartWith(party({ userId: 'x', memberType: 'advisor' }), parent)).toBe(false);
  });

  it('refuses yourself and inactive people', () => {
    expect(canStartWith(party({ userId: 'a' }), party({ userId: 'a' }))).toBe(false);
    expect(canStartWith(party({ userId: 'a' }), party({ userId: 'b', active: false }))).toBe(false);
  });
});

describe('message helpers', () => {
  it('merges pages oldest first without duplicates', () => {
    const m = (id: number) => ({ id }) as ChatMessage;
    expect(mergeMessages([m(3), m(2)], [m(2), m(1)]).map((x) => x.id)).toEqual([1, 2, 3]);
  });

  it('validates a body as the server does', () => {
    expect(validBody('  hi  ')).toBe(true);
    expect(validBody('line\nbreak\ttab')).toBe(true);
    expect(validBody('   ')).toBe(false);
    expect(validBody('a'.repeat(2001))).toBe(false);
    expect(validBody('bell\u0007')).toBe(false);
  });
});
