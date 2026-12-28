import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router';

import { useAuth, usePolicy } from '@/auth';
import { useMarkToursSeen, useMyOnboarding, useResetTours, useSeenTours } from '@/data/hooks';
import type { TourKey } from '@/domain';
import { ROUTE_PATTERNS } from '@/lib/routes';

import { TourDialog } from './components/TourDialog';
import { TourContext } from './tourContext';
import { planTour, type TourCard } from './tourSets';

/**
 * Test builds only: the full-stack browser suite (playwright.supabase.config.ts) sets
 * VITE_E2E_NO_AUTO_TOUR so the first-sign-in tour does not cover the page every flow starts on.
 * "Show the tour again" still opens it. Production builds never set it.
 */
const AUTO_TOUR_OFF = import.meta.env.VITE_E2E_NO_AUTO_TOUR === 'true';

/** Screens the tour never opens over: sign-in, the first sign-in wizard, the questionnaire, consent. */
const QUIET_PATHS: readonly string[] = [
  ROUTE_PATTERNS.login,
  ROUTE_PATTERNS.signup,
  ROUTE_PATTERNS.welcome,
  ROUTE_PATTERNS.onboarding,
  ROUTE_PATTERNS.acceptTerms,
  ROUTE_PATTERNS.forgotPassword,
];

/**
 * Opens the role tour once per sign-in, after the first sign-in wizard and the questionnaire, and
 * offers the replay. It waits for the questionnaire to be answered or skipped, and for the seen keys.
 * Only the database remembers what was seen: nothing is written to the device, and closing the panel
 * with Escape or its close button marks nothing (the tour is back at the next sign-in). The panel does
 * not cover the app: each card opens its own screen behind it (TourDialog).
 */
export function TourProvider({ children }: { children: ReactNode }) {
  const { subject } = useAuth();
  const policy = usePolicy();
  const location = useLocation();
  const navigate = useNavigate();
  const onboarding = useMyOnboarding();
  const seenQuery = useSeenTours({ enabled: !!subject });
  const markSeen = useMarkToursSeen();
  const reset = useResetTours();
  /** The person who has already had the automatic tour in this sign-in (one per session). */
  const [handledFor, setHandledFor] = useState<string | null>(null);
  const [replayOpen, setReplayOpen] = useState(false);

  const userId = subject?.userId ?? null;
  const seen = useMemo(() => new Set<TourKey>(seenQuery.data ?? []), [seenQuery.data]);
  // The home-screen steps are no longer a tour card: the install guide after the welcome page shows them
  // (features/intro, owner follow-ups 2026-12-28).
  const plan = useMemo(() => {
    if (!subject) return null;
    return planTour(
      subject.memberType,
      subject.roles.map((r) => r.role),
      seen,
      policy,
    );
  }, [subject, seen, policy]);

  const questionnaireDone =
    onboarding.data?.state === 'completed' || onboarding.data?.state === 'skipped';
  const quiet = QUIET_PATHS.includes(location.pathname) || location.pathname.startsWith('/invite/');
  const hasCards = (plan?.cards.length ?? 0) > 0;
  const autoOpen =
    !AUTO_TOUR_OFF &&
    !!userId &&
    hasCards &&
    seenQuery.isSuccess &&
    questionnaireDone &&
    !quiet &&
    handledFor !== userId;
  const open = (replayOpen || autoOpen) && hasCards && !!plan;

  const replay = useCallback(() => {
    reset.mutate(undefined, { onSuccess: () => setReplayOpen(true) });
  }, [reset]);

  const close = () => {
    setReplayOpen(false);
    setHandledFor(userId);
  };

  /** Готово: the shown sets are marked seen; the last card's screen stays open. */
  const finish = () => {
    const keys = plan?.sets.map((s) => s.key) ?? [];
    if (keys.length > 0) markSeen.mutate(keys);
    close();
  };

  /** Each card opens its screen behind the panel (owner, 2026-12-28); a card with no screen stays put. */
  const pathname = location.pathname;
  const show = (card: TourCard) => {
    const to = card.to?.();
    if (to && to !== pathname) void navigate(to);
  };

  const value = useMemo(() => ({ replay }), [replay]);
  return (
    <TourContext.Provider value={value}>
      {children}
      {open && plan ? (
        <TourDialog
          cards={plan.cards}
          formal={subject?.memberType === 'parent'}
          onFinish={finish}
          onDismiss={close}
          onShow={show}
          // From home (the landing after sign-in) or a replay, the tour opens its first screen; over any
          // other page (an email's link, a reload) it stays there until Напред.
          showFirstScreen={replayOpen || location.pathname === ROUTE_PATTERNS.home}
        />
      ) : null}
    </TourContext.Provider>
  );
}
