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

/**
 * The welcome page (owner follow-ups 2026-12-28): four sections whose default text is in the app
 * (i18n `intro.defaults`). A system administrator may store a replacement per audience and language
 * (`welcome_texts` and `set_welcome_texts`, 20260101980500); '' means "use the default".
 */
export const WELCOME_SECTIONS = ['whatsNew', 'rules', 'advice', 'requests'] as const;
export type WelcomeSection = (typeof WELCOME_SECTIONS)[number];
/** Parents are addressed formally ("вие"), so they have their own text. */
export type WelcomeAudience = 'member' | 'parent';
export type WelcomeLanguage = 'en' | 'bg';
export const WELCOME_TEXT_MAX = 2000;
export type WelcomeSectionTexts = Record<WelcomeSection, string>;
export type WelcomeTexts = Record<WelcomeAudience, Record<WelcomeLanguage, WelcomeSectionTexts>>;
