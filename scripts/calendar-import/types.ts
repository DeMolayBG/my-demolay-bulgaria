/** Shared shapes of the 2026–27 calendar import (M2h.5). */
export const CATEGORIES = [
  'meeting',
  'ceremony',
  'service',
  'social',
  'education',
  'sports',
  'conference',
  'fundraiser',
] as const;
export type Category = (typeof CATEGORIES)[number];

/** One record of the schedule file, cells as read (never logged). */
export interface ScheduleRecord {
  line: number;
  date: string;
  day: string;
  chapter: string;
  event: string;
  notes: string;
}

/** A resolved row, ready for service_calendar_import. */
export interface CalendarRow {
  line: number;
  key: string;
  sourceHash: string;
  scope: 'national' | 'chapter';
  chapterCode?: string;
  category: Category;
  titleBg: string;
  titleEn: string;
  descriptionBg: string;
  descriptionEn: string;
  date: string;
  startTime?: string;
  endTime?: string;
  status: 'published' | 'draft';
  needsDetails: boolean;
}

/** `chapter-names.json`: the national words and, per registry code, the names and cities of a chapter. */
export interface ChapterNames {
  national: string[];
  chapters: Record<string, string[]>;
}
