import { useSubject } from '@/auth';
import { useChapterOfficers } from '@/data/hooks';
import type { ID } from '@/domain';
import type { OfficeRecordSubject } from '@/domain/offices';
import { toSofiaDateKey } from '@/i18n/format';
import { clock } from '@/lib/clock';

import { heldOfficesOf, recordSubjectOf } from './officesView';

/**
 * The signed-in user as the recorder rule sees them at a chapter: roles and, like the server
 * (20260101940090), the offices they hold by an open term in the chapter's Offices panel.
 */
export function useRecordSubject(chapterId: ID | null): OfficeRecordSubject {
  const subject = useSubject();
  const officers = useChapterOfficers(chapterId);
  return recordSubjectOf(
    subject,
    chapterId,
    heldOfficesOf(officers.data, subject?.userId, toSofiaDateKey(clock.now())),
  );
}
