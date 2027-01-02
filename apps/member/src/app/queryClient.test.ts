import { afterEach, describe, expect, it, vi } from 'vitest';

import { onlineManager } from '@tanstack/react-query';

import { ForbiddenError, NetworkError, UnauthorizedError } from '@/data/errors';
import { queryKeys } from '@/data/hooks/queryKeys';
import { repositories } from '@/data/registry';
import { i18n } from '@/i18n';

import { createQueryClient, refetchLabelsWhenEnglishArrives } from './queryClient';

afterEach(() => {
  vi.restoreAllMocks();
  onlineManager.setOnline(true);
});

function setup(signedIn: boolean) {
  const logout = vi.spyOn(repositories.auth, 'logout').mockResolvedValue(undefined);
  const client = createQueryClient();
  client.setQueryData(queryKeys.auth.session(), signedIn ? { user: 'somebody' } : null);
  const fail = (error: Error) =>
    client
      .fetchQuery({ queryKey: ['probe'], queryFn: () => Promise.reject(error) })
      .catch(() => undefined);
  return { client, logout, fail };
}

describe('a query the server refuses because the session is gone', () => {
  it.each([
    ['a locked account', new ForbiddenError('account_inactive')],
    ['an expired session', new UnauthorizedError('session_expired')],
  ])('ends the session and removes its tokens: %s', async (_name, error) => {
    const { client, logout, fail } = setup(true);
    await fail(error);
    expect(client.getQueryData(queryKeys.auth.session())).toBeNull();
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it('survives a sign-out that fails', async () => {
    const { client, logout, fail } = setup(true);
    logout.mockRejectedValue(new Error('offline'));
    await fail(new ForbiddenError('account_inactive'));
    expect(client.getQueryData(queryKeys.auth.session())).toBeNull();
  });

  it('does nothing when nobody is signed in, or for another refusal', async () => {
    const out = setup(false);
    await out.fail(new UnauthorizedError('session_expired'));
    expect(out.logout).not.toHaveBeenCalled();
    const { client, logout, fail } = setup(true);
    await fail(new ForbiddenError('permission_denied'));
    expect(client.getQueryData(queryKeys.auth.session())).not.toBeNull();
    expect(logout).not.toHaveBeenCalled();
  });
});

describe('offline (the installed app on a dropped connection)', () => {
  it('fails a write made offline with its error instead of pausing it', async () => {
    onlineManager.setOnline(false);
    const client = createQueryClient();
    const mutation = client.getMutationCache().build(client, {
      mutationFn: () => Promise.reject(new NetworkError()),
    });
    await expect(mutation.execute(undefined)).rejects.toBeInstanceOf(NetworkError);
    expect(mutation.state.status).toBe('error');
    expect(mutation.state.isPaused).toBe(false);
  });

  it('settles a read made offline (error state, no endless skeleton)', async () => {
    onlineManager.setOnline(false);
    const client = createQueryClient();
    await expect(
      client.fetchQuery({
        queryKey: ['offline-probe'],
        queryFn: () => Promise.reject(new NetworkError()),
        retry: false,
      }),
    ).rejects.toBeInstanceOf(NetworkError);
    expect(client.getQueryState(['offline-probe'])?.fetchStatus).toBe('idle');
  });

  it('keeps refetching on reconnect for queries without data', () => {
    const defaults = createQueryClient().getDefaultOptions().queries;
    expect(defaults?.networkMode).toBe('always');
    expect(defaults?.refetchOnReconnect).toBe(true);
  });
});

/** What i18next's store emits after addResourceBundle. */
function added(lng: string) {
  (i18n.store as unknown as { emit: (event: string, ...args: string[]) => void }).emit(
    'added',
    lng,
    'translation',
  );
}

describe('refetchLabelsWhenEnglishArrives', () => {
  it('invalidates the queries that hold bilingual labels when English arrives', () => {
    const client = createQueryClient();
    client.setQueryData([...queryKeys.notifications.all, 'list'], []);
    client.setQueryData([...queryKeys.audit.all, 'list'], []);
    client.setQueryData([...queryKeys.members.all, 'list'], []);
    const stop = refetchLabelsWhenEnglishArrives(client);
    try {
      added('bg');
      expect(client.getQueryState([...queryKeys.notifications.all, 'list'])?.isInvalidated).toBe(
        false,
      );
      added('en');
      expect(client.getQueryState([...queryKeys.notifications.all, 'list'])?.isInvalidated).toBe(
        true,
      );
      expect(client.getQueryState([...queryKeys.audit.all, 'list'])?.isInvalidated).toBe(true);
      expect(client.getQueryState([...queryKeys.members.all, 'list'])?.isInvalidated).toBe(false);
    } finally {
      stop();
    }
  });
});
