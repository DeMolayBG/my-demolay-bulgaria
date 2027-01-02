import { Suspense, useEffect, useState, type ReactNode } from 'react';
import { ErrorBoundary, type FallbackProps } from 'react-error-boundary';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router';

import type { AppRouteDefinition } from '@/app/routes';
import { RequirePermission, useAuth } from '@/auth';
import { ErrorState, OfflineState } from '@/components/common/ErrorState';
import { PageSkeleton } from '@/components/common/LoadingSkeletons';
import { PermissionDenied } from '@/components/common/PermissionDenied';
import { useTrackPage } from '@/data/hooks';
import { claimAutoRecovery, isChunkLoadError, reloadToLatest } from '@/features/shell/pwa/recovery';
import { reportError } from '@/lib/monitoring';

/**
 * A page chunk that cannot load: offline → the offline state, whose "Try again" reloads (the app
 * shell is precached, and a failed lazy import is not retried by React); online → one automatic
 * recovery to the latest version (recovery.ts), then a manual "Reload" if it happens again soon.
 */
function ChunkErrorFallback() {
  const { t } = useTranslation();
  const offline = typeof navigator !== 'undefined' && !navigator.onLine;
  const [recovering, setRecovering] = useState(false);
  // In an effect, not in render: React may render a fallback and throw that render away.
  useEffect(() => {
    if (offline || !claimAutoRecovery()) return;
    void Promise.resolve().then(() => {
      setRecovering(true);
      return reloadToLatest();
    });
  }, [offline]);
  if (offline) {
    return <OfflineState variant="page" onRetry={() => window.location.reload()} />;
  }
  return (
    <ErrorState
      variant="page"
      title={t('shell.errors.updateTitle')}
      description={t('shell.errors.updateDescription')}
      mapStatus={false}
      isRetrying={recovering}
      onRetry={() => {
        setRecovering(true);
        void reloadToLatest();
      }}
    />
  );
}

/** Route-level error boundary fallback: never a blank screen. */
export function RouteErrorFallback({ error, resetErrorBoundary }: FallbackProps) {
  const { t } = useTranslation();
  if (isChunkLoadError(error)) return <ChunkErrorFallback />;
  return (
    <ErrorState
      variant="page"
      error={error}
      title={t('shell.errors.pageTitle')}
      description={t('shell.errors.pageDescription')}
      onRetry={resetErrorBoundary}
    />
  );
}

/**
 * Wraps every routed page: permission guard (core RequirePermission → designed PermissionDenied),
 * error boundary (reset on navigation) and Suspense with a layout-shaped skeleton. It also records the
 * page view by route id for the usage analytics (M2g.7); the Administration frame is left out, so an
 * admin section counts once.
 */
export function RouteView({
  route,
  children,
  fallback,
}: {
  route: AppRouteDefinition;
  children: ReactNode;
  /** Suspense fallback override (default: PageSkeleton shaped like the route). */
  fallback?: ReactNode;
}) {
  const location = useLocation();
  const { user } = useAuth();
  useTrackPage(route.id === 'admin' ? null : route.id, user?.id);
  const content = (
    <ErrorBoundary
      FallbackComponent={RouteErrorFallback}
      onError={(error) => reportError(error)}
      resetKeys={[location.pathname]}
    >
      <Suspense fallback={fallback ?? <PageSkeleton variant={route.skeleton} />}>
        {children}
      </Suspense>
    </ErrorBoundary>
  );
  if (!route.access) return content;
  // An Administration section renders inside AdminLayout, which already owns the page <h1>.
  const denied = <PermissionDenied variant={route.admin ? 'section' : 'page'} />;
  return 'routeId' in route.access ? (
    <RequirePermission routeId={route.access.routeId} deniedFallback={denied}>
      {content}
    </RequirePermission>
  ) : (
    <RequirePermission anyOf={route.access.anyOf} deniedFallback={denied}>
      {content}
    </RequirePermission>
  );
}
