import type { PublicChapterRow } from '@db/contracts/publicSite';

/** Fictional chapters, for tests and local work only. */
const chapter = (
  n: number,
  slug: string,
  city_en: string,
  city_bg: string,
  founded_at: string | null,
): PublicChapterRow => ({
  id: `c0a00000-0000-4000-8000-00000000000${n}`,
  slug,
  name_en: `${city_en} Demo Chapter`,
  name_bg: `Демо обител ${city_bg}`,
  city_en,
  city_bg,
  description_en: 'Demo data: a fictional chapter.\n\nIt exists for tests only.',
  description_bg: 'Демо данни: измислена обител.\n\nСъществува само за тестове.',
  founded_at,
  image_path: null,
});

export const fixtureChapters: PublicChapterRow[] = [
  chapter(1, 'demo-sofia', 'Sofia', 'София', '2021-06-05'),
  chapter(2, 'demo-plovdiv', 'Plovdiv', 'Пловдив', '2022-05-15'),
  chapter(3, 'demo-varna', 'Varna', 'Варна', '2023-07-01'),
  chapter(4, 'demo-burgas', 'Burgas', 'Бургас', null),
  chapter(5, 'demo-tarnovo', 'Veliko Tarnovo', 'Велико Търново', '2023-04-08'),
];
