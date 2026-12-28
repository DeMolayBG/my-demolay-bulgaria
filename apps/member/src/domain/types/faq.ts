import type { ID, ISODateTime, LocalizedText } from './common';

/**
 * The help center FAQ (M2h.3, M2h.9). The shapes repeat the JSON of the FAQ functions
 * (supabase/migrations/20260101970230_faq_rpcs.sql; zod in supabase/contracts/help.ts).
 */
export const FAQ_MAX_ITEMS = 60;
export const FAQ_QUESTION_MAX = 200;
export const FAQ_ANSWER_MAX = 1500;

export interface FaqItem {
  id: ID;
  position: number;
  question: LocalizedText;
  /** Resolved for readers (the support address in place of the token); raw in the editor list. */
  answer: LocalizedText;
  published: boolean;
  updatedAt: ISODateTime;
}

export interface FaqInput {
  questionBg: string;
  questionEn: string;
  answerBg: string;
  answerEn: string;
  published: boolean;
}
