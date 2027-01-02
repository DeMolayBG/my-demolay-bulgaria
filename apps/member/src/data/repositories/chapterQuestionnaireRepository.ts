import type {
  ChapterQuestionnaire,
  ID,
  QuestionnaireInput,
  QuestionnaireOverview,
  QuestionnaireReview,
} from '@/domain';

/** The beta chapter questionnaire (owner decision 2026-12-24) and the administrator's review of it. */
export interface ChapterQuestionnaireRepository {
  /**
   * The signed-in person's questionnaire forms: one per chapter of theirs (a member's own chapter; for a parent,
   * each chapter where they have a linked child — owner decision 2027-01-02), each with the switch, the chapter,
   * the answers and its upcoming events. Never empty: one entry with `chapterId: null` when the person has no chapter.
   */
  forms(): Promise<ChapterQuestionnaire[]>;

  /**
   * Saves (or edits) the person's answers for one of their chapters (the first when `chapterId` is omitted);
   * every question is optional. Audited. Returns that chapter's form.
   * @throws ValidationError({ field: i18nKey }) (also `chapterId` when it is not one of the person's chapters),
   *   ConflictError when the switch is off or the person has no chapter.
   */
  save(input: QuestionnaireInput, chapterId?: ID): Promise<ChapterQuestionnaire>;

  /** Every chapter with its number of answers (system.manage). */
  overview(): Promise<QuestionnaireOverview>;

  /** All answers of one chapter next to the chapter as it is now (system.manage). */
  review(chapterId: ID): Promise<QuestionnaireReview>;

  /** Marks the chapter reviewed (or removes the mark). Audited, system.manage. */
  markReviewed(
    chapterId: ID,
    reviewed: boolean,
  ): Promise<{ chapterId: ID; reviewedAt: string | null }>;

  /** Switches the questionnaire on or off for everybody. Audited, system.manage. */
  setEnabled(enabled: boolean): Promise<{ enabled: boolean }>;
}
