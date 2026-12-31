import {
  enquiryDeletedSchema,
  enquiryDetailSchema,
  enquiryListSchema,
} from '@db/contracts/enquiries';

import { NotFoundError } from '@/data/errors';
import type { EnquiryRepository } from '@/data/repositories';

import { isUuid } from '../dto';
import { callRpc, type SupabaseDeps } from '../rpc';

/** Supabase `EnquiryRepository` (M5.7) over the band-99 enquiry RPCs. Every rule is in SQL. */
export function createSupabaseEnquiryRepository(deps: SupabaseDeps): EnquiryRepository {
  const entity = (id: string) => ({ type: 'enquiry', id });
  const known = (id: string) => {
    if (!isUuid(id)) throw new NotFoundError('enquiry', id);
  };

  return {
    async list(filter = {}) {
      return callRpc(
        deps,
        'enquiry_list',
        {
          p_status: filter.status ?? null,
          p_chapter: filter.chapterId ?? null,
          p_limit: filter.limit ?? 50,
          p_before: filter.before ?? null,
        },
        { contract: enquiryListSchema },
      );
    },

    async get(id) {
      known(id);
      return callRpc(
        deps,
        'enquiry_get',
        { p_id: id },
        { entity: entity(id), contract: enquiryDetailSchema },
      );
    },

    async setStatus(id, status) {
      known(id);
      return callRpc(
        deps,
        'enquiry_set_status',
        { p_id: id, p_status: status },
        { audited: true, entity: entity(id), contract: enquiryDetailSchema },
      );
    },

    async delete(id) {
      known(id);
      await callRpc(
        deps,
        'enquiry_delete',
        { p_id: id },
        { audited: true, entity: entity(id), contract: enquiryDeletedSchema },
      );
    },
  };
}
