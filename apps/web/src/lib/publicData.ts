import type { PublicData } from './publicData.types';

/** Placeholder of the M5.0 shared commit: every read fails. M5.5 implements it. */
export function publicData(): PublicData {
  const unavailable = () => Promise.resolve({ ok: false } as const);
  return {
    chapters: unavailable,
    chapter: unavailable,
    posts: unavailable,
    post: unavailable,
    events: unavailable,
  };
}
