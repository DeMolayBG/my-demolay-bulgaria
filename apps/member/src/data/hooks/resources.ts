import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { repositories } from '@/data/registry';
import { idempotent } from '@/data/requestId';
import type {
  ID,
  LibrarySubmission,
  ResourceInput,
  ResourceListQuery,
  ResourceSubmitInput,
  ResourceView,
} from '@/domain';

import { queryKeys } from './queryKeys';
import { invalidateDomains, type QueryOptions } from './utils';

/** Resource library. Key: resources.list(query) */
export function useResources(
  query: ResourceListQuery = {},
  options?: QueryOptions<ResourceView[]>,
) {
  return useQuery({
    queryKey: queryKeys.resources.list(query),
    queryFn: () => repositories.resources.list(query),
    placeholderData: (previous) => previous,
    ...options,
  });
}

/** One resource. Key: resources.detail(resourceId) */
export function useResource(
  resourceId: ID | null | undefined,
  options?: QueryOptions<ResourceView>,
) {
  return useQuery({
    ...options,
    queryKey: queryKeys.resources.detail(resourceId ?? ''),
    queryFn: () => repositories.resources.get(resourceId ?? ''),
    enabled: !!resourceId && (options?.enabled ?? true),
  });
}

function useResourceCommand<V>(fn: (variables: V) => Promise<ResourceView>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (resource) => {
      client.setQueryData(queryKeys.resources.detail(resource.id), resource);
      return invalidateDomains(client, ['resources', 'audit', 'translations', 'notifications']);
    },
  });
}

export const useCreateResource = () =>
  useResourceCommand(({ input, file }: { input: ResourceInput; file?: File }) =>
    idempotent(() => repositories.resources.create(input, file)),
  );
export const useUpdateResource = () =>
  useResourceCommand(
    ({ resourceId, input, file }: { resourceId: ID; input: ResourceInput; file?: File }) =>
      idempotent(() => repositories.resources.update(resourceId, input, file)),
  );
export const useArchiveResource = () =>
  useResourceCommand((resourceId: ID) =>
    idempotent(() => repositories.resources.archive(resourceId)),
  );
export const useRestoreResource = () =>
  useResourceCommand((resourceId: ID) =>
    idempotent(() => repositories.resources.restore(resourceId)),
  );

/** Requests a download (a signed URL in production, a simulated ticket in the demo). */
export function useDownloadResource() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (resourceId: ID) => repositories.resources.download(resourceId),
    onSuccess: () => client.invalidateQueries({ queryKey: queryKeys.resources.all }),
  });
}

/**
 * Reads a file in the app: the same ticket as a download, then the bytes in memory. Not cached, so
 * the bytes are not kept by the query client (every open is its own authorised request).
 */
export function useReadResourceFile() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (resourceId: ID) => repositories.resources.readFile(resourceId),
    gcTime: 0,
    onSuccess: () => client.invalidateQueries({ queryKey: queryKeys.resources.all }),
  });
}

/** The caller's own library submissions (M2g.5). Key: resources.mine() */
export function useMySubmissions(options?: QueryOptions<LibrarySubmission[]>) {
  return useQuery({
    queryKey: queryKeys.resources.mine(),
    queryFn: () => repositories.resources.listMine(),
    ...options,
  });
}

/** The approver's queue (M2g.5). Key: resources.pending(chapterId) */
export function usePendingResources(
  chapterId: ID | null = null,
  options?: QueryOptions<{ items: LibrarySubmission[]; total: number }>,
) {
  return useQuery({
    queryKey: queryKeys.resources.pending(chapterId),
    queryFn: () => repositories.resources.listPending(chapterId),
    ...options,
  });
}

export const useSubmitResource = () =>
  useResourceCommand(({ input, file }: { input: ResourceSubmitInput; file: File }) =>
    idempotent(() => repositories.resources.submit(input, file)),
  );
export const useWithdrawResource = () =>
  useResourceCommand((resourceId: ID) =>
    idempotent(() => repositories.resources.withdraw(resourceId)),
  );
export const useApproveResource = () =>
  useResourceCommand((resourceId: ID) =>
    idempotent(() => repositories.resources.approve(resourceId)),
  );
export const useRejectResource = () =>
  useResourceCommand(({ resourceId, reason }: { resourceId: ID; reason: string }) =>
    idempotent(() => repositories.resources.reject(resourceId, reason)),
  );
