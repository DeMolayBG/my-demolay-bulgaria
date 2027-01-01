import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { repositories } from '@/data/registry';
import type { EnquiryListFilter, EnquiryStatus } from '@/data/repositories/enquiryRepository';
import { idempotent } from '@/data/requestId';
import type { ID } from '@/domain';

import { queryKeys } from './queryKeys';
import { invalidateDomains } from './utils';

/** Enquiries from the public website (M5.7). */
const PAGE_SIZE = 50;

/** Newest first, a page at a time; `newCount` of the first page counts all the new ones. */
export function useEnquiries(filter: Pick<EnquiryListFilter, 'status' | 'chapterId'>) {
  return useInfiniteQuery({
    queryKey: queryKeys.enquiries.list(filter),
    queryFn: ({ pageParam }) =>
      repositories.enquiries.list({
        ...filter,
        limit: PAGE_SIZE,
        ...(pageParam && { before: pageParam }),
      }),
    initialPageParam: '',
    getNextPageParam: (last) =>
      last.items.length === PAGE_SIZE ? last.items.at(-1)?.createdAt : undefined,
  });
}

export function useEnquiry(id: ID) {
  return useQuery({
    queryKey: queryKeys.enquiries.detail(id),
    queryFn: () => repositories.enquiries.get(id),
  });
}

export function useSetEnquiryStatus() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (vars: { id: ID; status: EnquiryStatus }) =>
      idempotent(() => repositories.enquiries.setStatus(vars.id, vars.status)),
    onSuccess: () => invalidateDomains(client, ['enquiries', 'audit']),
  });
}

export function useDeleteEnquiry() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: ID) => idempotent(() => repositories.enquiries.delete(id)),
    onSuccess: async (_result, id) => {
      // the open page must not ask again for what is gone
      await client.invalidateQueries({
        queryKey: queryKeys.enquiries.detail(id),
        refetchType: 'none',
      });
      await client.invalidateQueries({ queryKey: queryKeys.enquiries.lists() });
      await invalidateDomains(client, ['audit']);
    },
  });
}
