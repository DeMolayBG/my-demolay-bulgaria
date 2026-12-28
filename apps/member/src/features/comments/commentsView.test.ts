import { describe, expect, it } from 'vitest';

import type { Comment, CommentPage } from '@/domain';

import { hideCommentSchema, mergeCommentPages, validComment } from './commentsView';

const comment = (id: string): Comment => ({
  id,
  author: null,
  body: id,
  hidden: false,
  hiddenReason: null,
  deleted: false,
  createdAt: '2026-12-01T10:00:00.000Z',
  mine: false,
});
const page = (ids: string[], hasMore: boolean): CommentPage => ({
  items: ids.map(comment),
  hasMore,
  canHide: false,
  canComment: true,
});

describe('commentsView', () => {
  it('accepts 1 to 1000 characters of plain text after trimming', () => {
    expect(validComment('  hello  ')).toBe(true);
    expect(validComment('   ')).toBe(false);
    expect(validComment('x'.repeat(1000))).toBe(true);
    expect(validComment('x'.repeat(1001))).toBe(false);
    expect(validComment(`bell${String.fromCharCode(7)}`)).toBe(false);
    expect(validComment('two\nlines')).toBe(true);
  });

  it('puts older pages first and drops duplicates', () => {
    const merged = mergeCommentPages([page(['c', 'd'], true), page(['a', 'b', 'c'], false)]);
    expect(merged.map((c) => c.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(mergeCommentPages(undefined)).toEqual([]);
  });

  it('requires a known hide reason', () => {
    expect(hideCommentSchema.safeParse({ reason: 'spam' }).success).toBe(true);
    expect(hideCommentSchema.safeParse({ reason: '' }).success).toBe(false);
  });
});
