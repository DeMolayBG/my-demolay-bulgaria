import {
  publicChapterRowSchema,
  publicEventRowSchema,
  publicPostRowSchema,
} from '@db/contracts/publicSite';
import { z } from 'zod';

import { webEnv } from './env';
import type { PublicData, PublicResult } from './publicData.types';

/*
 * The only reads of the database (M5): the three public views, with the publishable key, on the
 * server, at each request. Nothing is kept, so something withdrawn disappears at once. A failure of
 * any kind (no settings, no answer in time, an unexpected column) is `ok: false`, never an error page.
 */

const TIMEOUT_MS = 5_000;
/** A stop for a list that has no paging of its own. */
const MAX_ROWS = 200;

interface Rows<T> {
  rows: T[];
  total: number;
}

async function readView<T>(
  view: 'public_chapters' | 'public_posts' | 'public_events',
  schema: z.ZodType<T>,
  query: Record<string, string>,
  { count = false } = {},
): Promise<PublicResult<Rows<T>>> {
  const { SUPABASE_URL: url, SUPABASE_PUBLISHABLE_KEY: key } = webEnv();
  try {
    if (!url || !key) throw new Error('the database settings are not set');
    const params = new URLSearchParams({ select: '*', ...query });
    const response = await fetch(`${url}/rest/v1/${view}?${params.toString()}`, {
      headers: { apikey: key, accept: 'application/json', ...(count && { prefer: 'count=exact' }) },
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    // "*/25" or "0-11/25"; 416 is how PostgREST answers a page past the last one.
    const total = Number(response.headers.get('content-range')?.split('/')[1] ?? NaN);
    if (count && response.status === 416 && Number.isFinite(total))
      return { ok: true, data: { rows: [], total } };
    if (!response.ok) throw new Error(`status ${response.status}`);
    const rows = z.array(schema).parse(await response.json());
    if (count && !Number.isFinite(total)) throw new Error('no row count');
    return { ok: true, data: { rows, total: count ? total : rows.length } };
  } catch (error) {
    // The view and the kind of fault only: no address, key or content.
    const reason = error instanceof z.ZodError ? 'unexpected columns or values' : String(error);
    console.error(`Reading ${view} failed: ${reason}`);
    return { ok: false };
  }
}

function rowsOf<T>(result: PublicResult<Rows<T>>): PublicResult<T[]> {
  return result.ok ? { ok: true, data: result.data.rows } : result;
}

function firstOf<T>(result: PublicResult<Rows<T>>): PublicResult<T | null> {
  return result.ok ? { ok: true, data: result.data.rows[0] ?? null } : result;
}

const restData: PublicData = {
  async chapters() {
    return rowsOf(
      await readView('public_chapters', publicChapterRowSchema, { order: 'city_en.asc,slug.asc' }),
    );
  },
  async chapter(slug) {
    return firstOf(
      await readView('public_chapters', publicChapterRowSchema, { slug: `eq.${slug}`, limit: '1' }),
    );
  },
  async posts({ page, perPage, chapterId }) {
    const result = await readView(
      'public_posts',
      publicPostRowSchema,
      {
        order: 'published_at.desc,id.desc',
        limit: String(perPage),
        offset: String((page - 1) * perPage),
        ...(chapterId && { chapter_id: `eq.${chapterId}` }),
      },
      { count: true },
    );
    return result.ok
      ? { ok: true, data: { items: result.data.rows, total: result.data.total } }
      : result;
  },
  async post(slug) {
    return firstOf(
      await readView('public_posts', publicPostRowSchema, {
        public_slug: `eq.${slug}`,
        limit: '1',
      }),
    );
  },
  async events({ limit = MAX_ROWS } = {}) {
    return rowsOf(
      await readView('public_events', publicEventRowSchema, {
        order: 'starts_at.asc,id.asc',
        limit: String(limit),
      }),
    );
  },
};

/**
 * Fictional data for tests and local work. `parseWebEnv` refuses it in production, and a production
 * build leaves it out (next.config.ts).
 */
async function fixtures() {
  if (process.env.WEB_FIXTURES !== 'left-out') {
    return (await import('@web/fixtures')).fixtureData();
  }
  throw new Error('this build has no fixtures');
}

const fixtureSource: PublicData = {
  chapters: async () => (await fixtures()).chapters(),
  chapter: async (slug) => (await fixtures()).chapter(slug),
  posts: async (query) => (await fixtures()).posts(query),
  post: async (slug) => (await fixtures()).post(slug),
  events: async (query) => (await fixtures()).events(query),
};

export function publicData(): PublicData {
  return webEnv().WEB_DATA === 'fixtures' ? fixtureSource : restData;
}
