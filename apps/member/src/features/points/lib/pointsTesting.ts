/* eslint-disable no-restricted-imports -- test support: it records fictional points through the mock repository */
import { createMockPointsRepository } from '@/data/mock/repositories/pointsRepository';
import { setPointsEnabled, subjectOfUser } from '@/data/mock/services/points';
import { signInAsUser } from '@/data/mock/testing';
import { db } from '@/data/store';
import type { ID } from '@/domain';
import { toSofiaDateKey } from '@/i18n/format';
import { clock } from '@/lib/clock';

/** Test helpers of the points screens (tests only; mock store, chapter ch-1). Never imported by a page. */
export const POINTS_CH = 'ch-1';
export const pointsRepo = createMockPointsRepository();

export function dayOffset(offset = 0): string {
  return toSofiaDateKey(new Date(clock.now().getTime() + offset * 86_400_000));
}

export function officeHolder(office: 'mc' | 'sc' | 'jc' | 'scribe'): ID {
  const term = db.get('officeTerms', `term-${POINTS_CH}-${office}`);
  if (!term?.userId) throw new Error(`no ${office} term in the seed`);
  return term.userId;
}

/** An active brother of ch-1 who holds none of the four offices and no role. */
export function plainBrother(): ID {
  const officers = (['mc', 'sc', 'jc', 'scribe'] as const).map(
    (o) => db.get('officeTerms', `term-${POINTS_CH}-${o}`)?.userId,
  );
  const m = db
    .find(
      'members',
      (x) =>
        x.chapterId === POINTS_CH &&
        x.memberType === 'active' &&
        db.get('users', x.userId)?.status === 'active' &&
        !officers.includes(x.userId) &&
        !db.find('roleAssignments', (ra) => ra.userId === x.userId && ra.endedAt === null).length,
    )
    .sort((a, b) => a.userId.localeCompare(b.userId))[0];
  if (!m) throw new Error('no plain brother in ch-1');
  return m.userId;
}

/** Turns the feature on and has the Scribe record "logistics" (10 points) for the user yesterday. */
export async function recordLogistics(userId: ID, reason = 'Set up the hall'): Promise<ID> {
  setPointsEnabled(true);
  signInAsUser(officeHolder('scribe'));
  const entry = await pointsRepo.record({
    subjectId: subjectOfUser(userId),
    categoryCode: 'logistics',
    activityDate: dayOffset(-1),
    reason,
  });
  return entry.id;
}

export { setPointsEnabled, subjectOfUser };
