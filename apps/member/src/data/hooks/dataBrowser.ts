import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { repositories } from '@/data/registry';
import type { DataBrowsePage, DataBrowseQuery, DataTable } from '@/domain';

import { queryKeys } from './queryKeys';
import { invalidateDomains, type QueryOptions } from './utils';

/**
 * One page of a table on the read-only data screen (data.browse). Every load writes an audit row on
 * the server, so a page is not refetched on focus or reconnect and stays fresh for five minutes.
 * Key: dataBrowser.page(table, query, page)
 */
export function useDataBrowse(
  table: DataTable,
  query: DataBrowseQuery,
  page: number,
  options?: QueryOptions<DataBrowsePage>,
) {
  return useQuery({
    queryKey: queryKeys.dataBrowser.page(table, query, page),
    queryFn: () => repositories.dataBrowser.browse(table, query, page),
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    placeholderData: keepPreviousData,
    ...options,
  });
}

/** Rows for the CSV (data.browse; audited, flagged when minors' rows are in it). */
export function useDataExport() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: { table: DataTable; query: DataBrowseQuery; confirmMinors: boolean }) =>
      repositories.dataBrowser.exportRows(input.table, input.query, {
        confirmMinors: input.confirmMinors,
      }),
    onSuccess: () => invalidateDomains(client, ['audit']),
  });
}
