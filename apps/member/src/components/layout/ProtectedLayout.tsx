import { Navigate } from 'react-router';

import { RequireAuth, useAuth } from '@/auth';
import { useSessionEnded } from '@/data/hooks';
import { useSession } from '@/data/hooks/auth';
import { RequireCurrentConsent } from '@/features/legal/components/RequireCurrentConsent';
import { IntroProvider } from '@/features/intro/IntroProvider';
import { TourProvider } from '@/features/tours/TourProvider';
import { paths } from '@/lib/routes';

import { AppLayout } from './AppLayout';
import { MfaGate } from './MfaGate';
import { OnboardingGate } from './OnboardingGate';
import { RestrictedParentGate } from './RestrictedParentGate';
import { SessionUnavailable, StartupLoader } from './SessionUnavailable';
import { useIsSigningOut } from './signOutState';

/**
 * Layout route for every signed-in page: core `RequireAuth` (signed-out visitors →
 * `/login?redirect=<page>`) around the app frame. After a deliberate sign-out it goes to a clean
 * `/login` instead, so the next person to sign in is not sent to the previous user's page.
 * A pending parent (restricted session) sees only the parent screen (RestrictedParentGate).
 * The two-step gate (MfaGate) comes first: until the code is entered nothing else mounts.
 * Then a person who has not accepted the current legal documents is sent to /accept-terms
 * (RequireCurrentConsent), then new accounts to the onboarding questionnaire once (OnboardingGate).
 * Inside the gates sits the role tour (TourProvider, M2g.10): tips for the person's roles, once.
 * A session that could not be read (no connection, a server error) is not a sign-out: it shows the
 * "can't reach" state with a retry instead of the login page, and a slow start offers a retry too.
 */
export function ProtectedLayout() {
  const { status } = useAuth();
  const signingOut = useIsSigningOut();
  const sessionEnded = useSessionEnded();
  const sessionQuery = useSession();
  // A session cut short (another tab, a locked account) says so on the login screen.
  if (sessionEnded && status === 'anonymous') {
    return <Navigate to={`${paths.login()}?reason=session_ended`} replace />;
  }
  if (signingOut && status === 'anonymous') return <Navigate to={paths.login()} replace />;
  if (sessionQuery.isError && sessionQuery.data === undefined) {
    return (
      <SessionUnavailable
        error={sessionQuery.error}
        onRetry={() => void sessionQuery.refetch()}
        isRetrying={sessionQuery.isFetching}
      />
    );
  }
  return (
    <RequireAuth loadingFallback={<StartupLoader onRetry={() => void sessionQuery.refetch()} />}>
      <MfaGate>
        <RestrictedParentGate>
          <RequireCurrentConsent>
            <OnboardingGate>
              <TourProvider>
                <IntroProvider>
                  <AppLayout />
                </IntroProvider>
              </TourProvider>
            </OnboardingGate>
          </RequireCurrentConsent>
        </RestrictedParentGate>
      </MfaGate>
    </RequireAuth>
  );
}
