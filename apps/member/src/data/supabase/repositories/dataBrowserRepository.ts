import { dataBrowsePageSchema, dataExportSchema } from '@db/contracts/dataBrowser';

import type { DataBrowserRepository } from '@/data/repositories';
import type { DataBrowsePage, DataBrowseQuery, DataExport } from '@/domain';

import { callRpc, type SupabaseDeps } from '../rpc';

/** Only the keys the server reads; empty values are left out. */
function queryJson(query: DataBrowseQuery): Record<string, string> {
  const out: Record<string, string> = {};
  const search = query.search?.trim();
  if (search) out.search = search;
  if (query.chapterId) out.chapterId = query.chapterId;
  if (query.status) out.status = query.status;
  return out;
}

/**
 * Supabase implementation of `DataBrowserRepository` over `public.data_browse` and
 * `public.data_browse_export` (migration 20260101986410). The database checks data.browse, keeps the
 * column allow-list and writes the audit rows.
 */
export function createSupabaseDataBrowserRepository(deps: SupabaseDeps): DataBrowserRepository {
  return {
    async browse(table, query, page) {
      return await callRpc<DataBrowsePage>(
        deps,
        'data_browse',
        { p_table: table, p_query: queryJson(query), p_page: page },
        { contract: dataBrowsePageSchema },
      );
    },

    async exportRows(table, query, options) {
      return await callRpc<DataExport>(
        deps,
        'data_browse_export',
        { p_table: table, p_query: queryJson(query), p_confirm_minors: options.confirmMinors },
        { contract: dataExportSchema },
      );
    },
  };
}
