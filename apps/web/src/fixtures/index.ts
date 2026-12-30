import type { PublicData } from '@web/lib/publicData.types';

import { fixtureChapters } from './chapters';
import { fixtureEvents } from './events';
import { fixturePosts } from './posts';

export { fixtureChapters, fixtureEvents, fixturePosts };

const ok = <T>(data: T) => Promise.resolve({ ok: true as const, data });

/** The same answers as the views give, from the fictional data. */
export function fixtureData(now: Date = new Date()): PublicData {
  return {
    chapters: () => ok([...fixtureChapters]),
    chapter: (slug) => ok(fixtureChapters.find((c) => c.slug === slug) ?? null),
    posts: ({ page, perPage, chapterId }) => {
      const all = fixturePosts.filter((p) => !chapterId || p.chapter_id === chapterId);
      return ok({ items: all.slice((page - 1) * perPage, page * perPage), total: all.length });
    },
    post: (slug) => ok(fixturePosts.find((p) => p.public_slug === slug) ?? null),
    events: ({ limit } = {}) => ok(fixtureEvents(now).slice(0, limit)),
  };
}
