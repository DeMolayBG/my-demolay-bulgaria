import { describe, expect, it } from 'vitest';

import {
  allowedParentsViews,
  parseParentsQuery,
  postKindLabelKey,
  serializeParentsQuery,
  validateParentPost,
} from './parentsView';

const parent = { canPost: true, canModerate: false };
const member = { canPost: false, canModerate: false };
const moderator = { canPost: false, canModerate: true };

describe('parentsView', () => {
  it('offers My posts and Your children to parents and To review to moderators only', () => {
    expect(allowedParentsViews(parent)).toEqual(['feed', 'mine', 'children', 'library']);
    expect(allowedParentsViews(member)).toEqual(['feed', 'library']);
    expect(allowedParentsViews(moderator)).toEqual(['feed', 'library', 'review']);
  });

  it('falls back to the feed for an unknown or forbidden view', () => {
    expect(parseParentsQuery(new URLSearchParams('view=review'), member).view).toBe('feed');
    expect(parseParentsQuery(new URLSearchParams('view=nope'), parent).view).toBe('feed');
    expect(parseParentsQuery(new URLSearchParams('view=mine'), parent).view).toBe('mine');
  });

  it('opens the form from ?new=1 for parents only', () => {
    expect(parseParentsQuery(new URLSearchParams('new=1'), parent).newPost).toBe(true);
    expect(parseParentsQuery(new URLSearchParams('new=1'), member).newPost).toBe(false);
  });

  it('round-trips the query and leaves the defaults out', () => {
    expect(serializeParentsQuery({ view: 'feed', newPost: false }).toString()).toBe('');
    const params = serializeParentsQuery({ view: 'mine', newPost: true });
    expect(parseParentsQuery(params, parent)).toEqual({ view: 'mine', newPost: true, post: null });
  });

  it('opens one post from ?post=<id> for everyone, and ignores a malformed id', () => {
    expect(parseParentsQuery(new URLSearchParams('post=pp-1'), member).post).toBe('pp-1');
    expect(parseParentsQuery(new URLSearchParams('post=../x'), member).post).toBeNull();
    expect(serializeParentsQuery({ view: 'feed', newPost: false, post: 'pp-1' }).toString()).toBe(
      'post=pp-1',
    );
    expect(parseParentsQuery(new URLSearchParams('view=children'), member).view).toBe('feed');
    expect(parseParentsQuery(new URLSearchParams('view=children'), parent).view).toBe('children');
  });

  it('checks the title and text lengths', () => {
    expect(validateParentPost({ title: 'Hi', body: 'short' })).toEqual({
      title: 'parents.form.titleLength',
      body: 'parents.form.bodyLength',
    });
    expect(validateParentPost({ title: 'A real title', body: 'A text long enough.' })).toEqual({});
    expect(postKindLabelKey('idea')).toBe('parents.kinds.idea');
  });
});
