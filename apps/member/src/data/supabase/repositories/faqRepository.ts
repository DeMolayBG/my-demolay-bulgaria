import {
  faqItemSchema,
  faqListSchema,
  settingResultSchema,
  supportEmailSchema,
} from '@db/contracts/help';

import type { FaqRepository } from '@/data/repositories';

import { callRpc, type SupabaseDeps } from '../rpc';

/**
 * Supabase implementation of `FaqRepository` (M2h.9) over the help functions of
 * 20260101970205_settings_support_email.sql and 20260101970230_faq_rpcs.sql. SQL applies every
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
  };
}
