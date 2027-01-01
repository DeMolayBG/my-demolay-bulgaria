import type { PublicChapterRow, PublicEventRow, PublicPostRow } from '@db/contracts/publicSite';

/** `ok: false` means that the read failed: the page says so in plain words and still answers 200. */
export type PublicResult<T> = { ok: true; data: T } | { ok: false };

export interface PostPage {
  items: PublicPostRow[];
  total: number;
}

/** Everything the site reads from the database (M5.5 implements it). Never cached between requests. */
export interface PublicData {
  /** The active chapters, by city. */
  chapters(): Promise<PublicResult<PublicChapterRow[]>>;
  /** `data: null` when there is no such chapter. */
  chapter(slug: string): Promise<PublicResult<PublicChapterRow | null>>;
  /** Newest first. `page` starts at 1. */
  posts(query: {
    page: number;
    perPage: number;
    chapterId?: string;
  }): Promise<PublicResult<PostPage>>;
  post(slug: string): Promise<PublicResult<PublicPostRow | null>>;
  /** Approved events from today on, soonest first. */
  events(query?: { limit?: number }): Promise<PublicResult<PublicEventRow[]>>;
}
