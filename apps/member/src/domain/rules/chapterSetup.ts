import type { ChapterSetupGaps, SetupQuestion } from '@/domain/types/chapterSetup';
import type { OfficeCode } from '@/domain/types/offices';

/**
 * The questions of "About your chapter" (M2e.5), pure. Office gaps only: an office with no open
 * term. The Chairman's question comes first when that office is empty, then the offices in the
 * order of the Протокол. Activity gaps are not asked: `chapter_setup_gaps` carries no attendance,
 * reply or dues data to judge them by (recorded departure).
 */
export function findGaps(gaps: Pick<ChapterSetupGaps, 'vacantOffices'>): SetupQuestion[] {
  const offices: OfficeCode[] = [...gaps.vacantOffices];
  const chairman = offices.indexOf('chairman');
  if (chairman > 0) {
    offices.splice(chairman, 1);
    offices.unshift('chairman');
  }
  return offices.map((officeCode) => ({ kind: 'office_holder', officeCode }));
}

/** Show the step or the card: questions left, not answered yet, "Ask me later" not used up. */
export function setupStillOpen(
  gaps: Pick<ChapterSetupGaps, 'vacantOffices' | 'progress'>,
): boolean {
  return findGaps(gaps).length > 0 && gaps.progress.completedAt === null;
}
