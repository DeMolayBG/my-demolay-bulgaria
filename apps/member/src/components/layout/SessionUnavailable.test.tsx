import { afterEach, describe, expect, it, vi } from 'vitest';

import { ProtectedLayout } from '@/components/layout/ProtectedLayout';
import { NetworkError } from '@/data/errors';
import { repositories } from '@/data/registry';
import {
  act,
  axeViolations,
  createTestQueryClient,
  renderWithProviders,
  screen,
  waitFor,
} from '@/test';

import { SLOW_START_MS, StartupLoader } from './SessionUnavailable';

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/**
 * The installed app starts while the session cannot be read (no connection, or a dropping one): the
 * session query has no data yet (the helper's seeded session is skipped) and its fetch fails.
 */
function startWithUnreadableSession(lang: 'en' | 'bg' = 'en') {
  const getSession = vi
    .spyOn(repositories.auth, 'getSession')
    .mockRejectedValue(new NetworkError());
  const queryClient = createTestQueryClient();
  vi.spyOn(queryClient, 'setQueryData').mockImplementationOnce(() => undefined);
  const view = renderWithProviders(<ProtectedLayout />, {
    queryClient,
    persona: null,
    lang,
    routes: [{ path: '/login', element: <p>the login page</p> }],
  });
  return { ...view, getSession, queryClient };
}

describe('a session that cannot be read at start-up', () => {
  it('shows "can\'t reach" with a retry, not the login page (no sign-out on a network error)', async () => {
    const { container, getSession, user } = startWithUnreadableSession();
    expect(
      await screen.findByRole('heading', { level: 1, name: "Can't reach My DeMolay" }),
    ).toBeInTheDocument();
    expect(screen.queryByText('the login page')).not.toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);

    const calls = getSession.mock.calls.length;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(getSession.mock.calls.length).toBeGreaterThan(calls));
  });

  it('shows the offline state when the device is offline', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    startWithUnreadableSession();
    expect(
      await screen.findByRole('heading', { level: 1, name: "You're offline" }),
    ).toBeInTheDocument();
    expect(screen.queryByText('the login page')).not.toBeInTheDocument();
  });

  it('shows it in Bulgarian by default wording (ти form)', async () => {
    startWithUnreadableSession('bg');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Няма връзка с My DeMolay' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Провери връзката си/)).toBeInTheDocument();
  });

  it('still sends a signed-out visitor to the login page', async () => {
    renderWithProviders(<ProtectedLayout />, {
      persona: null,
      routes: [{ path: '/login', element: <p>the login page</p> }],
    });
    expect(await screen.findByText('the login page')).toBeInTheDocument();
  });
});

describe('StartupLoader', () => {
  it('offers a retry when starting takes too long, and waits again after it', () => {
    vi.useFakeTimers();
    const onRetry = vi.fn();
    renderWithProviders(<StartupLoader onRetry={onRetry} />);
    expect(screen.queryByRole('heading', { name: 'The connection is slow' })).toBeNull();
    act(() => {
      vi.advanceTimersByTime(SLOW_START_MS);
    });
    const retry = screen.getByRole('button', { name: 'Try again' });
    expect(screen.getByRole('heading', { name: 'The connection is slow' })).toBeInTheDocument();
    act(() => {
      retry.click();
    });
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('heading', { name: 'The connection is slow' })).toBeNull();
    act(() => {
      vi.advanceTimersByTime(SLOW_START_MS);
    });
    expect(screen.getByRole('heading', { name: 'The connection is slow' })).toBeInTheDocument();
  });
});
