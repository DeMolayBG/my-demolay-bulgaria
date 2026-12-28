import {
  faqItemSchema,
  faqListSchema,
  settingResultSchema,
  supportEmailSchema,
  welcomeTextsSchema,
} from '@db/contracts/help';

import type { FaqRepository } from '@/data/repositories';

import { callRpc, type SupabaseDeps } from '../rpc';

/**
 * Supabase implementation of `FaqRepository` (M2h.9) over the help functions of
 * 20260101970205_settings_support_email.sql and 20260101970230_faq_rpcs.sql, and the welcome page
 * texts of 20260101980500_welcome_texts.sql. SQL applies every
 * rule; the request id goes with each audited call.
 */
export function createSupabaseFaqRepository(deps: SupabaseDeps): FaqRepository {
  return {
    async list() {
      return callRpc(deps, 'list_faq', {}, { contract: faqListSchema });
    },
    async listAll() {
      return callRpc(deps, 'faq_list_all', {}, { contract: faqListSchema });
    },
    async upsert(id, input) {
      return callRpc(
        deps,
        'faq_upsert',
        { p_id: id, p_input: input },
        { contract: faqItemSchema, audited: true },
      );
    },
    async remove(id) {
      await callRpc(deps, 'faq_delete', { p_id: id }, { audited: true });
    },
    async reorder(ids) {
      return callRpc(
        deps,
        'faq_reorder',
        { p_ids: ids },
        { contract: faqListSchema, audited: true },
      );
    },
    async supportEmail() {
      return callRpc(deps, 'get_support_email', {}, { contract: supportEmailSchema });
    },
    async setSupportEmail(value) {
      const result = await callRpc(
        deps,
        'set_setting',
        { p_key: 'support_email', p_value: value },
        { contract: settingResultSchema, audited: true },
      );
      return result.value;
    },
    async welcomeTexts() {
      return callRpc(deps, 'welcome_texts', {}, { contract: welcomeTextsSchema });
    },
    async setWelcomeTexts(audience, language, texts) {
      return callRpc(
        deps,
        'set_welcome_texts',
        { p_audience: audience, p_lang: language, p_texts: texts },
        { contract: welcomeTextsSchema, audited: true },
      );
    },
  };
}
