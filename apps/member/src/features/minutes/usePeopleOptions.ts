import { useCan } from '@/auth';
import { useChapterOfficers, useChapterPeople } from '@/data/hooks';
import type { ID } from '@/domain';
import { useLocalized } from '@/i18n/public';

import type { PersonOption } from './attendance/AttendancePicker';
import { keyOf } from './minutesView';

const ROSTER = { page: 1, pageSize: 200 } as const;

/**
 * The people the minutes pickers offer: the chapter roster (`chapter_people_list`, for holders of
 * `person.chapter.read`) and the recorded office holders. Names only, no contact data.
 */
export function usePeopleOptions(chapterId: ID | null) {
  const { text } = useLocalized();
  const readsRoster = useCan('person.chapter.read', chapterId ? { chapterId } : undefined);
  const roster = useChapterPeople(chapterId, ROSTER, { enabled: readsRoster });
  const officers = useChapterOfficers(chapterId);
  const options: PersonOption[] = [];
  const seen = new Set<string>();
  for (const p of roster.data?.items ?? []) {
    const value = keyOf({ personId: p.id, userId: null });
    seen.add(value);
    options.push({ value, label: text(p.displayName) });
  }
  for (const slot of officers.data?.slots ?? []) {
    const holder = slot.term?.holder;
    if (!holder) continue;
    const value = keyOf(holder);
    if (!value || seen.has(value)) continue;
    seen.add(value);
    options.push({ value, label: text(holder.displayName) });
  }
  options.sort((a, b) => a.label.localeCompare(b.label));
  return { options, officers };
}
