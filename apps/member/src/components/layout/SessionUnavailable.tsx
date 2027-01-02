import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ErrorState } from '@/components/common/ErrorState';
import { FullPageLoader } from '@/components/common/LoadingSkeletons';

/** How long the start-up loader waits before it offers "try again" (a slow or dropping connection). */
export const SLOW_START_MS = 10_000;

/**
 * The signed-in area cannot start because the session or a start-up check could not be read (no
 * connection, a server error). It is not a sign-out: the stored sign-in stays, and the app tries again
 * when the connection comes back (`refetchOnReconnect`). Offline, the error maps to the offline state.
 */
export function SessionUnavailable({
  error,
  onRetry,
  isRetrying = false,
}: {
  error: unknown;
  onRetry: () => void;
  isRetrying?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <main
      id="main-content"
      className="min-h-dvh bg-background px-4 pt-[env(safe-area-inset-top)] text-foreground"
    >
      <ErrorState
        variant="page"
        error={error}
        title={t('shell.session.unavailableTitle')}
        description={t('shell.session.unavailableDescription')}
        onRetry={onRetry}
        isRetrying={isRetrying}
      />
    </main>
  );
}

/** The start-up loader; after `SLOW_START_MS` it says the connection is slow and offers a retry. */
export function StartupLoader({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation();
  const [slow, setSlow] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_START_MS);
    return () => clearTimeout(timer);
  }, [attempt]);
  if (!slow) return <FullPageLoader />;
  return (
    <main
      id="main-content"
      className="min-h-dvh bg-background px-4 pt-[env(safe-area-inset-top)] text-foreground"
    >
      <ErrorState
        variant="page"
        mapStatus={false}
        title={t('shell.session.slowTitle')}
        description={t('shell.session.slowDescription')}
        onRetry={() => {
          setSlow(false);
          setAttempt((n) => n + 1);
          onRetry();
        }}
      />
    </main>
  );
}
