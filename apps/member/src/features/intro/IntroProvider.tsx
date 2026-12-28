import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router';

import { useAuth, usePolicy } from '@/auth';
import { useMarkToursSeen, useMyOnboarding, useSeenTours } from '@/data/hooks';
import type { TourKey } from '@/domain';
import { usePwaInstall } from '@/features/shell/pwa/usePwaInstall';
import { planTour } from '@/features/tours/tourSets';
import { ROUTE_PATTERNS } from '@/lib/routes';

import { InstallGuideDialog } from './components/InstallGuideDialog';
import { WelcomeDialog } from './components/WelcomeDialog';
import { IntroContext } from './introContext';

/** As the tour: the full-stack browser suite switches the automatic screens off. */
const AUTO_OFF = import.meta.env.VITE_E2E_NO_AUTO_TOUR === 'true';

/** As the tour: never over sign-in, the first sign-in wizard, the questionnaire or consent. */
const QUIET_PATHS: readonly string[] = [
  ROUTE_PATTERNS.login,
  ROUTE_PATTERNS.signup,
  ROUTE_PATTERNS.welcome,
  ROUTE_PATTERNS.onboarding,
  ROUTE_PATTERNS.acceptTerms,
  ROUTE_PATTERNS.forgotPassword,
];

type Step = 'welcome' | 'install';

/**
 * The welcome page, then the install guide (owner follow-ups 2026-12-28), once per account, right after
 * the role tips. It does not drive the tour: it waits until the database records every tour set the
 * person would be shown as seen (the tour marks them when it is finished or skipped), so an Escape on
 * the tour, which marks nothing, keeps these back too. `welcome` and `install` are tour keys, so "Show
 * the tour again" (which forgets every key) brings them back after the replayed tour. The install guide
 * is skipped while the app runs installed. Continue or Done marks the step; Escape marks nothing and
 * ends the sequence for this sign-in. Both can be opened again from More and Help.
 */
export function IntroProvider({ children }: { children: ReactNode }) {
  const { subject } = useAuth();
  const policy = usePolicy();
  const location = useLocation();
  const onboarding = useMyOnboarding();
  const seenQuery = useSeenTours({ enabled: !!subject });
  const markSeen = useMarkToursSeen();
  const pwa = usePwaInstall();
  const [handledFor, setHandledFor] = useState<string | null>(null);
  const [finished, setFinished] = useState<{ userId: string | null; steps: readonly Step[] }>({
    userId: null,
    steps: [],
  });
  const [manual, setManual] = useState<Step | null>(null);

  const userId = subject?.userId ?? null;
  const seen = useMemo(() => new Set<TourKey>(seenQuery.data ?? []), [seenQuery.data]);
  const tourLeft = useMemo(() => {
    if (!subject) return true;
    return (
      planTour(
        subject.memberType,
        subject.roles.map((r) => r.role),
        seen,
        policy,
      ).cards.length > 0
    );
  }, [subject, seen, policy]);
  const done = finished.userId === userId ? finished.steps : [];

  const questionnaireDone =
    onboarding.data?.state === 'completed' || onboarding.data?.state === 'skipped';
  const quiet = QUIET_PATHS.includes(location.pathname) || location.pathname.startsWith('/invite/');
  const autoReady =
    !AUTO_OFF &&
    !!userId &&
    seenQuery.isSuccess &&
    questionnaireDone &&
    !quiet &&
    !tourLeft &&
    handledFor !== userId;
  const pending: Step[] = [];
  if (!seen.has('welcome') && !done.includes('welcome')) pending.push('welcome');
  if (!pwa.isInstalled && !seen.has('install') && !done.includes('install'))
    pending.push('install');
  const step: Step | null = manual ?? (autoReady ? (pending[0] ?? null) : null);

  const openWelcome = useCallback(() => setManual('welcome'), []);
  const openInstall = useCallback(() => setManual('install'), []);

  const dismiss = () => {
    if (manual) setManual(null);
    else setHandledFor(userId);
  };
  const finish = (which: Step) => {
    if (!seen.has(which)) markSeen.mutate([which]);
    setFinished((current) => ({
      userId,
      steps: [...(current.userId === userId ? current.steps : []), which],
    }));
    setManual(null);
  };

  const value = useMemo(() => ({ openWelcome, openInstall }), [openWelcome, openInstall]);
  const formal = subject?.memberType === 'parent';
  return (
    <IntroContext.Provider value={value}>
      {children}
      {step === 'welcome' && subject ? (
        <WelcomeDialog
          audience={formal ? 'parent' : 'member'}
          onContinue={() => finish('welcome')}
          onDismiss={dismiss}
        />
      ) : null}
      {step === 'install' && subject ? (
        <InstallGuideDialog formal={formal} onDone={() => finish('install')} onDismiss={dismiss} />
      ) : null}
    </IntroContext.Provider>
  );
}
