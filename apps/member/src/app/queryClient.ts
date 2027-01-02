import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';

import { ForbiddenError, isClientError, UnauthorizedError } from '@/data/errors';
import { endRefusedSession } from '@/data/hooks/auth';
import { queryKeys } from '@/data/hooks/queryKeys';
import { i18n } from '@/i18n';

/**
 * Query defaults:
 *  - Typed 4xx-like errors (unauthorized, forbidden, not found, validation, conflict, rate limited)
 *    are never retried; other failures retry up to 2 times.
 *  - 30 s stale time; no refetch on window focus (keeps live demos stable).
 *  - A query that fails because the session is gone (`account_inactive`, `session_expired`) ends
 *    the session and removes its stored tokens, so a reload does not bring it back.
 */
export function createQueryClient(): QueryClient {
  const endIfSessionGone = (error: unknown) => {
    if (
      (error instanceof ForbiddenError && error.reason === 'account_inactive') ||
      (error instanceof UnauthorizedError && error.reason === 'session_expired')
    ) {
      endRefusedSession(client);
    }
  };
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError: endIfSessionGone }),
    mutationCache: new MutationCache({ onError: endIfSessionGone }),
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        gcTime: 5 * 60_000,
        refetchOnWindowFocus: false,
        retry: (failureCount, error) => !isClientError(error) && failureCount < 2,
      },
      mutations: {
        retry: false,
      },
    },
  });
  return client;
}

/**
 * The Supabase adapter turns codes in notifications, audit summaries and role history into labels in
 * both languages (src/i18n/labelText.ts). English is a separate chunk (src/i18n/index.ts), so data
 * fetched before it arrived carries the Bulgarian label on its English side too. When English arrives,
 * those queries are refetched (active ones now, the rest on next use), so a later switch never shows
 * Bulgarian names in English text.
 */
export function refetchLabelsWhenEnglishArrives(client: QueryClient): () => void {
  const onAdded = (lng: string) => {
    if (lng !== 'en') return;
    for (const queryKey of [
      queryKeys.notifications.all,
      queryKeys.audit.all,
      queryKeys.roles.all,
    ]) {
      void client.invalidateQueries({ queryKey });
    }
  };
  i18n.store.on('added', onAdded);
  return () => i18n.store.off('added', onAdded);
}

export const queryClient = createQueryClient();
refetchLabelsWhenEnglishArrives(queryClient);
