import { useEffect } from 'react';

import { repositories } from '@/data/registry';
import type { ID, UsageEvent } from '@/domain';
import { env } from '@/lib/env';

/**
 * The browser side of the usage analytics (M2g.7). After sign-in it asks `usage-session` for a session id
 * (the server reads the address, the browser never sends one) and keeps it in memory for the life of the
 * page; each navigation adds one page event with the route **id** (never the path or the query). Events are
 * posted in batches of at most 20: when 20 are waiting, every 30 seconds, and when the page is hidden. Events
 * still waiting when the signed-in user changes are dropped (at most 30 seconds of page views).
 *
 * Nothing is stored on the device (no cookie, localStorage, sessionStorage or IndexedDB value), no device
 * identifier is read and no other address is contacted. A failure is dropped silently: usage is never worth
 * an error on screen. The demo backend records nothing (tracking runs on the Supabase build only).
 */

export const USAGE_BATCH = 20;
export const USAGE_FLUSH_MS = 30_000;

export interface UsageTrackerDeps {
  startSession(): Promise<{ sessionId: ID }>;
  track(sessionId: ID, events: readonly UsageEvent[]): Promise<number>;
  setInterval(run: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

export interface UsageTracker {
  /** The signed-in user changed (null after sign-out): a new user gets a new session. */
  setUser(userId: ID | null): void;
  page(routeId: string): void;
  flush(): Promise<void>;
  dispose(): void;
}

export function createUsageTracker(deps: UsageTrackerDeps): UsageTracker {
  let user: ID | null = null;
  let session: Promise<ID | null> | null = null;
  let queue: UsageEvent[] = [];
  let last: string | null = null;
  let timer: unknown = null;

  const stopTimer = () => {
    if (timer !== null) deps.clearInterval(timer);
    timer = null;
  };

  const flush = async () => {
    if (queue.length === 0 || !session) return;
    const batch = queue.slice(0, USAGE_BATCH);
    queue = queue.slice(USAGE_BATCH);
    const id = await session;
    if (!id) {
      queue = [];
      return;
    }
    await deps.track(id, batch).catch(() => undefined);
    if (queue.length > 0) await flush();
  };

  return {
    setUser(userId) {
      if (userId === user) return;
      // The previous person's unsent events are dropped: by now their sign-in is gone, and a call with the
      // next person's (or no) token would be refused or counted for the wrong person.
      user = userId;
      last = null;
      queue = [];
      stopTimer();
      session = userId
        ? deps.startSession().then(
            (answer) => answer.sessionId,
            () => null,
          )
        : null;
      if (userId) timer = deps.setInterval(() => void flush(), USAGE_FLUSH_MS);
    },
    page(routeId) {
      if (!user || routeId === last) return;
      last = routeId;
      queue.push({ kind: 'page', key: routeId });
      if (queue.length >= USAGE_BATCH) void flush();
    },
    flush,
    dispose() {
      stopTimer();
      queue = [];
      session = null;
      user = null;
    },
  };
}

let shared: UsageTracker | null = null;

function sharedTracker(): UsageTracker {
  if (!shared) {
    shared = createUsageTracker({
      startSession: () => repositories.usage.startSession(),
      track: (sessionId, events) => repositories.usage.track(sessionId, events),
      setInterval: (run, ms) => globalThis.setInterval(run, ms),
      clearInterval: (handle) => globalThis.clearInterval(handle as number),
    });
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') void shared?.flush();
      });
    }
  }
  return shared;
}

/**
 * Records one page view of `routeId` for the signed-in `userId` (M2g.7). A no-op on the demo backend, for a
 * signed-out visitor and when `routeId` is null.
 */
export function useTrackPage(routeId: string | null, userId: ID | null | undefined) {
  useEffect(() => {
    if (env.dataSource !== 'supabase') return;
    const tracker = sharedTracker();
    tracker.setUser(userId ?? null);
    if (routeId && userId) tracker.page(routeId);
  }, [routeId, userId]);
}
