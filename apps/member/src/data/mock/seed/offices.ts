import type { DatabaseCollections, OfficeTermRecord } from '@/data/store/schema';
import { termEnd } from '@/domain/offices';
import type { OfficeCode } from '@/domain/types/offices';
import { toSofiaDateKey } from '@/i18n/format';

import { DEMO_USER_IDS } from './demoAccounts';
import type { SeedContext } from './context';

/**
 * Fictional office holders (M2e.2) for the seeded chapters, read from the imported positions of
 * the seeded members. The demo personas keep their roles: those come from the position mapping
 * (`source = 'mapping'`), so these seeded terms project no second role row; a term recorded in
 * the app projects as `record_office` does. Where a chapter has two people on one position (the
 * demo personas and a content member), the persona holds the office.
 *
 * Most terms started about four months before the seed time; Kapitan Petko Voyvoda's Master
 * Councilor started fourteen months before, so the panel shows a term holding over (317.8).
 */

const POSITION_OFFICES: Readonly<Record<string, OfficeCode>> = {
  CH_MASTER_COUNCILOR: 'mc',
  CH_SENIOR_COUNCILOR: 'sc',
  CH_JUNIOR_COUNCILOR: 'jc',
  CH_TREASURER: 'treasurer',
  CH_SECRETARY: 'scribe',
  CH_CHAIRMAN: 'chairman',
  CH_CHAPLAIN: 'chaplain',
  CH_MARSHAL: 'marshal',
  CH_ORATOR: 'orator',
  CH_ALMONER: 'almoner',
  CH_SENTINEL: 'sentinel',
  CH_STANDARD_BEARER: 'standard_bearer',
  CH_SENIOR_DEACON: 'senior_deacon',
};

const PERSONAS: readonly string[] = Object.values(DEMO_USER_IDS);

function dayKey(ctx: SeedContext, daysAgo: number): string {
  return toSofiaDateKey(new Date(ctx.now.getTime() - daysAgo * 24 * 3600 * 1000));
}

export function seedOfficeTerms(
  ctx: SeedContext,
  collections: Pick<DatabaseCollections, 'members'>,
): OfficeTermRecord[] {
  const taken = new Map<string, OfficeTermRecord>();
  const members = Object.values(collections.members).sort(
    (a, b) =>
      Number(PERSONAS.includes(b.userId)) - Number(PERSONAS.includes(a.userId)) ||
      a.userId.localeCompare(b.userId),
  );
  for (const member of members) {
    const code = member.importedPosition?.code;
    const office = code ? POSITION_OFFICES[code] : undefined;
    if (!office) continue;
    const key = `${member.chapterId}:${office}`;
    if (taken.has(key)) continue;
    const holdingOver = member.chapterId === 'ch-2' && office === 'mc';
    const startsOn = dayKey(ctx, holdingOver ? 425 : 120);
    taken.set(key, {
      id: `term-${member.chapterId}-${office}`,
      chapterId: member.chapterId,
      officeCode: office,
      personId: null,
      userId: member.userId,
      startsOn,
      endsOn: termEnd(startsOn),
      closedOn: null,
      closeReason: null,
      basis: 'admin',
      minutesId: null,
      gapAnswerId: null,
      recordedBy: DEMO_USER_IDS.sysadmin,
      reason: 'Recorded from the chapter records (demo data)',
      createdAt: `${startsOn}T09:00:00.000Z`,
      closedBy: null,
      closeNote: null,
    });
  }
  return [...taken.values()];
}
