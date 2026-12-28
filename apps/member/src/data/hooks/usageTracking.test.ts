import { describe, expect, it } from 'vitest';

import type { UsageEvent } from '@/domain';

import { createUsageTracker, USAGE_BATCH, USAGE_FLUSH_MS } from './usageTracking';

function setup(options: { startFails?: boolean } = {}) {
  const sent: Array<{ sessionId: string; events: UsageEvent[] }> = [];
  const intervals: Array<{ run: () => void; ms: number; cleared: boolean }> = [];
  let started = 0;
  const tracker = createUsageTracker({
    startSession: () => {
      started += 1;
      return options.startFails
        ? Promise.reject(new Error('unavailable'))
        : Promise.resolve({ sessionId: `session-${started}` });
    },
    track: (sessionId, events) => {
      sent.push({ sessionId, events: [...events] });
      return Promise.resolve(events.length);
    },
    setInterval: (run, ms) => {
      const handle = { run, ms, cleared: false };
      intervals.push(handle);
      return handle;
    },
    clearInterval: (handle) => {
      (handle as { cleared: boolean }).cleared = true;
    },
  });
  return { tracker, sent, intervals, started: () => started };
}

describe('the usage tracker (M2g.7)', () => {
  it('starts one session per signed-in user and sends route ids only, one per navigation', async () => {
    const { tracker, sent, started } = setup();
    tracker.page('home');
    tracker.setUser('user-1');
    tracker.setUser('user-1');
    tracker.page('home');
    tracker.page('home');
    tracker.page('events');
    await tracker.flush();
    expect(started()).toBe(1);
    expect(sent).toEqual([
      {
        sessionId: 'session-1',
        events: [
          { kind: 'page', key: 'home' },
          { kind: 'page', key: 'events' },
        ],
      },
    ]);
    await tracker.flush();
    expect(sent).toHaveLength(1);
  });

  it('sends at most 20 per call, at 20 and every 30 seconds', async () => {
    const { tracker, sent, intervals } = setup();
    tracker.setUser('user-1');
    expect(intervals[0]?.ms).toBe(USAGE_FLUSH_MS);
    for (let i = 0; i < USAGE_BATCH + 3; i += 1) tracker.page(`route${i}`);
    await Promise.resolve();
    await Promise.resolve();
    expect(sent[0]?.events).toHaveLength(USAGE_BATCH);
    intervals[0]?.run();
    await tracker.flush();
    expect(sent.map((call) => call.events.length)).toEqual([USAGE_BATCH, 3]);
  });

  it("sends the previous person's events with their session, then starts a new one", async () => {
    const { tracker, sent, intervals, started } = setup();
    tracker.setUser('user-1');
    tracker.page('news');
    tracker.setUser('user-2');
    tracker.page('profile');
    await tracker.flush();
    await Promise.resolve();
    expect(started()).toBe(2);
    expect(sent).toEqual([
      { sessionId: 'session-1', events: [{ kind: 'page', key: 'news' }] },
      { sessionId: 'session-2', events: [{ kind: 'page', key: 'profile' }] },
    ]);
    expect(intervals[0]?.cleared).toBe(true);
    tracker.setUser(null);
    tracker.page('home');
    await tracker.flush();
    expect(sent).toHaveLength(2);
  });

  it('drops events when the session could not start, and never throws', async () => {
    const { tracker, sent } = setup({ startFails: true });
    tracker.setUser('user-1');
    tracker.page('home');
    await expect(tracker.flush()).resolves.toBeUndefined();
    expect(sent).toEqual([]);
  });
});
