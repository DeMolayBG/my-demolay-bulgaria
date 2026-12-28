import type { SetupAnswerInput, SetupPerson } from '@/domain/types/chapterSetup';
import type { OfficeCode } from '@/domain/types/offices';

/** The "skip for now" choice of a question: no answer is sent. */
export const SKIP = 'skip';

/** A person choice: `p:<personId>` or `u:<userId>`. */
export function personChoice(person: Pick<SetupPerson, 'personId' | 'userId'>): string {
  return person.personId ? `p:${person.personId}` : `u:${person.userId ?? ''}`;
}

/** The answer a choice sends, or null when skipped. */
export function answerFor(
  officeCode: OfficeCode,
  choice: string | undefined,
): SetupAnswerInput | null {
  if (!choice || choice === SKIP) return null;
  if (choice === 'vacant' || choice === 'unknown') {
    return { kind: 'office_holder', officeCode, answer: choice };
  }
  return {
    kind: 'office_holder',
    officeCode,
    answer: 'person',
    personId: choice.startsWith('p:') ? choice.slice(2) : null,
    userId: choice.startsWith('u:') ? choice.slice(2) : null,
  };
}
