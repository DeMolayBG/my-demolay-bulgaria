/**
 * Recovery after a new deployment (DECISIONS 2027-01-02 "Installed app: updates, offline and
 * sessions"). A page chunk that no longer exists on the server (its hash changed in a new deploy)
 * fails to import. Reloading alone is not enough for an installed app: the old service worker would
 * serve the old index.html with the same dead chunk names again. So the recovery first asks the
 * service worker for the new version, activates it, and only then reloads, at most once in a while
 * automatically (no reload loops); after that the person gets a "Reload" button.
 */

/** A lazy chunk (JS or CSS) failed to download: offline, or a new deployment replaced the file. */
export function isChunkLoadError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return /dynamically imported module|Importing a module script failed|error loading dynamically|Unable to preload CSS|Failed to fetch/i.test(
    error.message,
  );
}

export const AUTO_RECOVERY_KEY = 'mdb.pwa.autoRecovery';
/** One automatic recovery per this window: a second failure soon after shows the manual screen. */
export const AUTO_RECOVERY_WINDOW_MS = 5 * 60_000;

/**
 * True (and remembered) when an automatic reload may happen now; false when one already happened in
 * the last few minutes, or when the browser keeps no session storage (then never reload on our own).
 */
export function claimAutoRecovery(now: number = Date.now()): boolean {
  try {
    const storage = globalThis.sessionStorage;
    const last = Number(storage.getItem(AUTO_RECOVERY_KEY) ?? 0);
    if (Number.isFinite(last) && last > 0 && now - last < AUTO_RECOVERY_WINDOW_MS) return false;
    storage.setItem(AUTO_RECOVERY_KEY, String(now));
    return true;
  } catch {
    return false;
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Resolves when `worker` reaches `installed` (waiting), or after `ms`. */
function untilInstalled(worker: ServiceWorker, ms: number): Promise<void> {
  return Promise.race([
    new Promise<void>((resolve) => {
      if (worker.state !== 'installing') return resolve();
      worker.addEventListener('statechange', () => {
        if (worker.state !== 'installing') resolve();
      });
    }),
    delay(ms),
  ]);
}

/** Resolves on the next `controllerchange`, or after `ms`. */
function untilControllerChange(container: ServiceWorkerContainer, ms: number): Promise<void> {
  return Promise.race([
    new Promise<void>((resolve) => {
      container.addEventListener('controllerchange', () => resolve(), { once: true });
    }),
    delay(ms),
  ]);
}

export interface ReloadDeps {
  container?: ServiceWorkerContainer;
  reload?: () => void;
  /** Longest wait for each step (update check, install, activation). */
  stepTimeoutMs?: number;
}

/**
 * Activates a newer service worker when there is one (check → wait until installed → SKIP_WAITING →
 * wait for the new controller), then reloads the page. Every step has a time limit, and the reload
 * always happens, also when any step fails.
 */
export async function reloadToLatest(deps: ReloadDeps = {}): Promise<void> {
  const container =
    deps.container ??
    (typeof navigator !== 'undefined' && 'serviceWorker' in navigator
      ? navigator.serviceWorker
      : undefined);
  const reload = deps.reload ?? (() => window.location.reload());
  const timeout = deps.stepTimeoutMs ?? 4000;
  try {
    const registration = container
      ? await Promise.race([container.getRegistration(), delay(timeout).then(() => undefined)])
      : undefined;
    if (container && registration) {
      await Promise.race([registration.update().catch(() => undefined), delay(timeout)]);
      if (registration.installing) await untilInstalled(registration.installing, timeout);
      const waiting = registration.waiting;
      if (waiting) {
        const changed = untilControllerChange(container, timeout);
        // The generated Workbox worker activates on this message (registerType 'prompt').
        waiting.postMessage({ type: 'SKIP_WAITING' });
        await changed;
      }
    }
  } catch {
    // Fall through to the reload: it is the best there is.
  }
  reload();
}

export interface UpdateCheckOptions {
  /** Regular check while the app stays open. */
  intervalMs?: number;
  /** Least time between two checks (a resume right after a check does not check again). */
  minGapMs?: number;
  /** Called on every resume when a new version is already waiting (to offer it again). */
  onWaiting?: () => void;
  now?: () => number;
}

/**
 * Keeps an installed app that stays in memory for days up to date: the browser checks for a new
 * service worker only on navigations, which a single-page app hardly makes. Checks on resume
 * (visibilitychange → visible) and every hour, never offline, never twice within `minGapMs`.
 * Returns the function that stops the checks.
 */
export function startUpdateChecks(
  registration: Pick<ServiceWorkerRegistration, 'update' | 'waiting' | 'installing'>,
  options: UpdateCheckOptions = {},
): () => void {
  const intervalMs = options.intervalMs ?? 60 * 60_000;
  const minGapMs = options.minGapMs ?? 5 * 60_000;
  const now = options.now ?? Date.now;
  let last = now();

  const check = () => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    if (registration.installing) return;
    if (now() - last < minGapMs) return;
    last = now();
    registration.update().catch(() => {
      // A failed check (flaky network, server error) is retried on the next resume or tick.
    });
  };

  const onVisibility = () => {
    if (document.visibilityState !== 'visible') return;
    if (registration.waiting) options.onWaiting?.();
    check();
  };

  const timer = setInterval(check, intervalMs);
  document.addEventListener('visibilitychange', onVisibility);
  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', onVisibility);
  };
}
