import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';

import { ForbiddenError, isClientError, UnauthorizedError } from '@/data/errors';
import { endRefusedSession } from '@/data/hooks/auth';

/**
 * Query defaults:
 *  - Typed 4xx-like errors (unauthorized, forbidden, not found, validation, conflict, rate limited)
 *    are never retried; other failures retry up to 2 times.
 *  - 30 s stale time; no refetch on window focus (keeps live demos stable).
 *  - `networkMode: 'always'`: a request made offline runs and fails with a NetworkError instead of
 *    pausing. A paused query showed an endless skeleton, and a paused write spun without an error and
 *    was lost when the app was closed (DECISIONS 2027-01-02 "Installed app"). Queries without data
 *    refetch when the connection comes back (`refetchOnReconnect`).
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
        refetchOnReconnect: true,
        networkMode: 'always',
        retry: (failureCount, error) => !isClientError(error) && failureCount < 2,
      },
      mutations: {
        retry: false,
        networkMode: 'always',
      },
    },
  });
  return client;
}

export const queryClient = createQueryClient();
