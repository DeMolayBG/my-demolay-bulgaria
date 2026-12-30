// @vitest-environment node
import {
  publicChapterRowSchema,
  publicEventRowSchema,
  publicPostRowSchema,
} from '@db/contracts/publicSite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fixtureChapters, fixtureData, fixtureEvents, fixturePosts } from '@web/fixtures';

import { parseWebEnv } from './env';
import { publicData } from './publicData';

const URL_ = 'https://db.example';
const KEY = 'sb_publishable_test';

const answer = (body: unknown, init: ResponseInit = {}) =>
  Promise.resolve(new Response(JSON.stringify(body), init));

const fetchMock = vi.fn<typeof fetch>();
const calls = () =>
  fetchMock.mock.calls.map(([input, init]) => ({ url: new URL(input as string), init: init! }));

beforeEach(() => {
  vi.stubEnv('WEB_DATA', 'supabase');
  vi.stubEnv('SUPABASE_URL', URL_);
  vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', KEY);
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  fetchMock.mockReset();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('the fixtures', () => {
  it('have exactly the shape of the three views', () => {
    for (const row of fixtureChapters) publicChapterRowSchema.parse(row);
    for (const row of fixturePosts) publicPostRowSchema.parse(row);
    for (const row of fixtureEvents()) publicEventRowSchema.parse(row);
  });

  it('page the news and narrow it to a chapter', async () => {
    const data = fixtureData();
    const second = await data.posts({ page: 2, perPage: 12 });
    expect(second).toMatchObject({ ok: true, data: { total: 14 } });
    expect(second.ok && second.data.items).toHaveLength(2);
    const chapterId = fixtureChapters[0]!.id;
    const own = await data.posts({ page: 1, perPage: 3, chapterId });
    expect(own.ok && own.data.items.every((post) => post.chapter_id === chapterId)).toBe(true);
  });

  it('are refused in production', () => {
    expect(() => parseWebEnv({ WEB_ENV: 'production', WEB_DATA: 'fixtures' })).toThrow('WEB_DATA');
  });
});

describe('reading the views', () => {
  it('asks a view with the publishable key only, uncached and with a time limit', async () => {
    fetchMock.mockReturnValue(answer(fixtureChapters));
    expect(await publicData().chapters()).toEqual({ ok: true, data: fixtureChapters });
    const [{ url, init }] = calls() as [ReturnType<typeof calls>[number]];
    expect(url.origin + url.pathname).toBe(`${URL_}/rest/v1/public_chapters`);
    expect(init.cache).toBe('no-store');
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.headers).toEqual({ apikey: KEY, accept: 'application/json' });
  });

  it('reads again at every call, so a withdrawn post is gone at once', async () => {
    fetchMock.mockReturnValueOnce(answer([fixturePosts[0]])).mockReturnValueOnce(answer([]));
    expect(await publicData().post('demo-news-1')).toEqual({ ok: true, data: fixturePosts[0] });
    expect(await publicData().post('demo-news-1')).toEqual({ ok: true, data: null });
    expect(calls()[0]!.url.searchParams.get('public_slug')).toBe('eq.demo-news-1');
  });

  it('pages the news, newest first', async () => {
    fetchMock.mockReturnValue(
      answer(fixturePosts.slice(12), { headers: { 'content-range': '12-13/14' } }),
    );
    const result = await publicData().posts({ page: 2, perPage: 12, chapterId: 'abc' });
    expect(result).toMatchObject({ ok: true, data: { total: 14 } });
    const [{ url, init }] = calls() as [ReturnType<typeof calls>[number]];
    expect(Object.fromEntries(url.searchParams)).toEqual({
      select: '*',
      order: 'published_at.desc,id.desc',
      limit: '12',
      offset: '12',
      chapter_id: 'eq.abc',
    });
    expect(init.headers).toMatchObject({ prefer: 'count=exact' });
  });

  it('a page past the last one is empty, not a failure', async () => {
    fetchMock.mockReturnValue(answer({}, { status: 416, headers: { 'content-range': '*/14' } }));
    expect(await publicData().posts({ page: 9, perPage: 12 })).toEqual({
      ok: true,
      data: { items: [], total: 14 },
    });
  });

  it('asks for the soonest events', async () => {
    fetchMock.mockReturnValue(answer([]));
    expect(await publicData().events({ limit: 3 })).toEqual({ ok: true, data: [] });
    const { url } = calls()[0]!;
    expect(url.pathname).toBe('/rest/v1/public_events');
    expect(url.searchParams.get('order')).toBe('starts_at.asc,id.asc');
    expect(url.searchParams.get('limit')).toBe('3');
  });

  it.each([
    ['an error status', () => answer({ message: 'no' }, { status: 404 })],
    ['no answer', () => Promise.reject(new DOMException('slow', 'TimeoutError'))],
    ['not JSON', () => Promise.resolve(new Response('<html>'))],
    ['a column too many', () => answer([{ ...fixtureChapters[0], meeting_place: 'x' }])],
  ])('%s is a failed read', async (_name, reply) => {
    fetchMock.mockImplementation(reply);
    expect(await publicData().chapters()).toEqual({ ok: false });
  });

  it('fails without settings, and asks nothing', async () => {
    vi.stubEnv('SUPABASE_URL', '');
    expect(await publicData().chapters()).toEqual({ ok: false });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
