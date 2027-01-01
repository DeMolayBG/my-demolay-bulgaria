import type { PublicPostRow } from '@db/contracts/publicSite';

import { fixtureChapters } from './chapters';

/**
 * Fictional news, newest first. Fourteen items, so that there is a second page; the newest one holds
 * HTML, which must be shown as text.
 */
const AUDIENCES = ['chapter', 'national', 'europe', 'multi_chapter'] as const;

export const fixturePosts: PublicPostRow[] = Array.from({ length: 14 }, (_, index) => {
  const n = index + 1;
  const audience_scope = AUDIENCES[index % AUDIENCES.length]!;
  const day = String(28 - index).padStart(2, '0');
  const published_at = `2026-11-${day}T09:00:00+00:00`;
  return {
    id: `d0a00000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    public_slug: `demo-news-${n}`,
    audience_scope,
    chapter_id: audience_scope === 'chapter' ? fixtureChapters[0]!.id : null,
    title_en: `Demo news ${n}`,
    title_bg: `Демо новина ${n}`,
    summary_en: `A short summary of demo news ${n}.`,
    summary_bg: `Кратко резюме на демо новина ${n}.`,
    body_en:
      n === 1
        ? 'This is <b>not bold</b> <script>alert(1)</script>.\nSecond line.\n\nSecond paragraph.'
        : 'Demo data: a fictional story.',
    body_bg:
      n === 1
        ? 'Това не е <b>удебелен</b> текст <script>alert(1)</script>.\nВтори ред.\n\nВтори абзац.'
        : 'Демо данни: измислена история.',
    published_at,
    signed_off_at: published_at,
    updated_at: published_at,
  };
});
