import type {
  FaqInput,
  FaqItem,
  ID,
  WelcomeAudience,
  WelcomeLanguage,
  WelcomeSectionTexts,
  WelcomeTexts,
} from '@/domain';

/**
 * The help center (M2h.9). SQL is the source of truth (20260101970205 and 970230); the mock repeats
 * every rule with the same error keys. Every write is audited with ids only, never the text.
 */
export interface FaqRepository {
  /** POST rpc/list_faq — published questions in position order, the support address resolved. */
  list(): Promise<FaqItem[]>;
  /** POST rpc/faq_list_all — every question with the raw token (help.manage). */
  listAll(): Promise<FaqItem[]>;
  /**
   * POST rpc/faq_upsert — creates (id null) or edits a question; both languages required.
   * @throws ValidationError `faqDb.errors.invalidInput`, `faqDb.errors.tooMany` (60).
   */
  upsert(id: ID | null, input: FaqInput): Promise<FaqItem>;
  /** POST rpc/faq_delete. */
  remove(id: ID): Promise<void>;
  /** POST rpc/faq_reorder — every id in the new order. */
  reorder(ids: ID[]): Promise<FaqItem[]>;
  /** POST rpc/get_support_email — '' when unset. */
  supportEmail(): Promise<string>;
  /** POST rpc/set_setting('support_email') — '' clears it. @throws ValidationError `faqDb.errors.invalidEmail`. */
  setSupportEmail(value: string): Promise<string>;
  /** POST rpc/welcome_texts — the stored welcome page texts ('' = the default text). */
  welcomeTexts(): Promise<WelcomeTexts>;
  /**
   * POST rpc/set_welcome_texts — the four sections of one audience and language (help.manage);
   * '' restores the default. @throws ValidationError `faqDb.errors.invalidInput`.
   */
  setWelcomeTexts(
    audience: WelcomeAudience,
    language: WelcomeLanguage,
    texts: WelcomeSectionTexts,
  ): Promise<WelcomeTexts>;
}
