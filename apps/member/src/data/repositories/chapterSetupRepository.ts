import type { ID } from '@/domain';
import type {
  ChapterSetupGaps,
  SetupAnswer,
  SetupAnswerInput,
  SetupProgress,
} from '@/domain/types/chapterSetup';

/**
 * The "About your chapter" gap questions and their review (M2e.5). The mock is the contract; the
 * SQL names are in brackets (band 94, `supabase/contracts/governance.ts`). Officer questions only
 * (owner answer 3 of 2026-12-24); "who is active" answers are proposals, never a status change.
 */
export interface ChapterSetupRepository {
  /** [`chapter_setup_gaps`] Vacant offices, the chapter's people, pending answers for a reviewer. */
  gaps(chapterId: ID): Promise<ChapterSetupGaps>;
  /** [`answer_chapter_setup`] 1 to 30 answers; a holder answer is applied when the gap rule allows. */
  answer(chapterId: ID, answers: SetupAnswerInput[]): Promise<SetupAnswer[]>;
  /** [`review_chapter_setup`] The Chairman (or an admin when there is none) applies or rejects. */
  review(answerId: ID, decision: 'apply' | 'reject'): Promise<SetupAnswer>;
  /** [`chapter_setup_defer`] "Ask me later", at most three times. */
  defer(chapterId: ID): Promise<SetupProgress>;
}
