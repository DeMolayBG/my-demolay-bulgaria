import { describe, expect, it } from 'vitest';

import { LaunchAbort, maskEmail, projectRef, readLaunchEnv, type LaunchClient } from './client.ts';
import { MAX_DEFAULT, parseSettings, run, type RunDeps } from './index.ts';

const ACTOR = '00000000-0000-4000-8000-0000000000a1';
const CHAPTER = 'c0a00000-0000-4000-8000-000000000001';
const ENV = {
  SUPABASE_URL: 'https://fictionalref.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'fictional-service-role-key-0000',
  CRON_SECRET: 'fictional-cron-secret-0000',
};
const recordId = (n: number) => `66666666-6666-4666-8666-${String(n).padStart(12, '0')}`;
const demId = (n: number) => `ZZ${String(n).padStart(5, '0')}`;

/**
 * A stand-in for the database and claim-send: `eligible` people wait; each chunk sends up to its limit until the
 * day's `budget` runs out (then the rest of the chunk is released and the answer is capped).
 */
function fakeWorld(over: { eligible?: number; budget?: number; failEvery?: boolean } = {}) {
  let eligible = over.eligible ?? 60;
  let budget = over.budget ?? 1000;
  let sent = 0;
  const bodies: Record<string, unknown>[] = [];
  const rpcs: { fn: string; args: Record<string, unknown> }[] = [];
  const preview = (limit: number) => ({
    options: { days: 14, limit, resend: false, force: false, chapterId: null, personId: null },
    totals: {
      eligible,
      claimed: 3,
      no_email: 2,
      no_dem_id: 1,
      minorsAmongEligible: 1,
      inactiveAmongEligible: 0,
    },
    perChapter: [
      {
        chapterId: CHAPTER,
        name: 'Fictional Chapter',
        records: eligible + 6,
        eligible,
        claimed: 3,
        no_email: 2,
        no_dem_id: 1,
      },
    ],
    eligibleDemIds: Array.from({ length: eligible }, (_, i) => demId(sent + i + 1)),
    withoutEmail: [
      { recordId: recordId(901), demId: demId(901) },
      { recordId: recordId(902), demId: null },
    ],
    withoutDemId: [{ recordId: recordId(903) }],
    unknown: [],
    addressInUse: [],
  });
  const client: LaunchClient = {
    rpc: (fn, args) => {
      rpcs.push({ fn, args });
      if (fn !== 'service_launch_preview') throw new Error(`unexpected ${fn}`);
      return Promise.resolve(preview((args.p_options as { limit: number }).limit));
    },
    resolveActor: () => Promise.resolve(ACTOR),
    claimSend: (body) => {
      bodies.push(body);
      const limit = body.limit as number;
      const take = Math.min(limit, eligible);
      const ok = over.failEvery ? 0 : Math.min(take, budget);
      const failed = over.failEvery ? take : 0;
      const released = take - ok - failed;
      budget -= ok;
      sent += ok;
      eligible -= take;
      return Promise.resolve({
        launch: true,
        sent: ok,
        failed,
        released,
        remaining: eligible,
        capped: released > 0,
        delivery: 'email',
      });
    },
  };
  return { client, bodies, rpcs, sentCount: () => sent };
}

function deps(client: LaunchClient, over: Partial<RunDeps> = {}): RunDeps & { lines: string[] } {
  const lines: string[] = [];
  return {
    log: (line) => lines.push(line),
    env: ENV,
    client,
    sleep: () => Promise.resolve(),
    lines,
    ...over,
  };
}

const APPLY = [
  '--actor-email',
  'fictional.admin@example.org',
  '--apply',
  '--confirm-project',
  'fictionalref',
];

describe('launch-invites settings', () => {
  it('has safe defaults and refuses out-of-range values', () => {
    const s = parseSettings(['--actor-email', 'fictional.admin@example.org']);
    expect([s.max, s.days, s.apply, s.force, s.resend]).toEqual([
      MAX_DEFAULT,
      14,
      false,
      false,
      false,
    ]);
    for (const bad of [
      ['--max', '0'],
      ['--max', '1001'],
      ['--days', '0'],
      ['--chapter', 'x'],
      ['--person', 'x'],
      ['--max', '2.5'],
    ]) {
      expect(() => parseSettings(['--actor-email', 'a@example.org', ...bad])).toThrow(LaunchAbort);
    }
    expect(() => parseSettings([])).toThrow(LaunchAbort);
    expect(() => parseSettings(['--actor-email', 'a@example.org', '--unknown'])).toThrow();
  });

  it('needs CRON_SECRET only to send, and masks the actor', () => {
    const { CRON_SECRET: _omit, ...noCron } = ENV;
    expect(readLaunchEnv(noCron, { send: false }).cronSecret).toBeNull();
    expect(() => readLaunchEnv(noCron, { send: true })).toThrow(LaunchAbort);
    expect(projectRef(ENV.SUPABASE_URL)).toBe('fictionalref');
    expect(maskEmail('fictional.admin@example.org')).toBe('f***@example.org');
  });
});

describe('launch-invites dry run', () => {
  it('reads the preview only and prints counts, DeM IDs and record ids', async () => {
    const w = fakeWorld({ eligible: 30 });
    const d = deps(w.client);
    const result = await run(['--actor-email', 'fictional.admin@example.org', '--max', '10'], d);
    expect(result.exitCode).toBe(0);
    expect(result.totals?.stopReason).toBe('dry_run');
    expect(w.bodies).toEqual([]);
    expect(w.rpcs.map((r) => r.fn)).toEqual(['service_launch_preview']);
    expect(w.rpcs[0]!.args).toEqual({ p_actor: ACTOR, p_options: { limit: 10, days: 14 } });
    const out = d.lines.join('\n');
    expect(out).toContain('Next run would send 10 of 30');
    expect(out).toContain(demId(1));
    expect(out).not.toContain(demId(11));
    expect(out).toContain(`${recordId(902)} / -`);
    expect(out).toContain(recordId(903));
    expect(out).toContain('Fictional Chapter');
    expect(out).toContain('Dry run: nothing was sent');
    // the actor's address is masked, and nothing else looks like an address
    expect(out).not.toContain('fictional.admin@example.org');
    expect(out.match(/@/g)?.length ?? 0).toBe(1);
  });

  it('does not need the operator secret', async () => {
    const w = fakeWorld();
    const { CRON_SECRET: _omit, ...noCron } = ENV;
    const result = await run(
      ['--actor-email', 'fictional.admin@example.org'],
      deps(w.client, { env: noCron }),
    );
    expect(result.exitCode).toBe(0);
  });
});

describe('launch-invites apply', () => {
  it('refuses without the typed project, or with another project', async () => {
    const w = fakeWorld();
    await expect(run(APPLY.slice(0, 3), deps(w.client))).rejects.toThrow(
      '--apply needs every guard',
    );
    await expect(run([...APPLY.slice(0, 4), 'otherref'], deps(w.client))).rejects.toThrow(
      'does not match',
    );
    expect(w.bodies).toEqual([]);
  });

  it('sends in chunks of at most 25 up to --max, with a new request id each time', async () => {
    const w = fakeWorld({ eligible: 60 });
    const result = await run([...APPLY, '--max', '55'], deps(w.client));
    expect(result.totals).toMatchObject({ sent: 55, chunks: 3, stopReason: 'max' });
    expect(w.bodies.map((b) => b.limit)).toEqual([25, 25, 5]);
    expect(new Set(w.bodies.map((b) => b.requestId)).size).toBe(3);
    expect(w.bodies[0]).toMatchObject({ launch: true, actorId: ACTOR, days: 14 });
  });

  it('stops when everyone was sent, and a second run sends nothing', async () => {
    const w = fakeWorld({ eligible: 30 });
    const first = await run([...APPLY, '--max', '500'], deps(w.client));
    expect(first.totals).toMatchObject({ sent: 30, stopReason: 'done', remaining: 0 });
    const second = await run([...APPLY, '--max', '500'], deps(w.client));
    expect(second.totals).toMatchObject({ sent: 0, chunks: 1, stopReason: 'done' });
    expect(w.sentCount()).toBe(30);
  });

  it('stops at the daily budget; the next run (the next day) sends exactly the rest', async () => {
    const w = fakeWorld({ eligible: 60, budget: 40 });
    const d1 = deps(w.client);
    const first = await run([...APPLY, '--max', '500'], d1);
    expect(first.totals).toMatchObject({
      sent: 40,
      released: 10,
      capped: true,
      stopReason: 'capped',
    });
    expect(d1.lines.join('\n')).toContain('Run the same command again tomorrow');
    // the budget resets and the released links are eligible again
    const w2 = fakeWorld({ eligible: 20 });
    const second = await run([...APPLY, '--max', '500'], deps(w2.client));
    expect(second.totals).toMatchObject({ sent: 20, stopReason: 'done' });
  });

  it('passes --resend, --force, --days, --chapter and --person through', async () => {
    const w = fakeWorld({ eligible: 1 });
    await run(
      [
        ...APPLY,
        '--resend',
        '--force',
        '--days',
        '3',
        '--chapter',
        CHAPTER,
        '--person',
        recordId(7),
      ],
      deps(w.client),
    );
    expect(w.bodies[0]).toMatchObject({
      resend: true,
      force: true,
      days: 3,
      chapterId: CHAPTER,
      personId: recordId(7),
    });
  });

  it('ends with exit code 1 after three chunks that deliver nothing', async () => {
    const w = fakeWorld({ eligible: 200, failEvery: true });
    const result = await run([...APPLY, '--max', '1000'], deps(w.client));
    expect(result.exitCode).toBe(1);
    expect(result.totals).toMatchObject({
      sent: 0,
      failed: 75,
      chunks: 3,
      stopReason: 'no_progress',
    });
  });

  it('stops after the chunk in progress when asked to', async () => {
    const w = fakeWorld({ eligible: 100 });
    let calls = 0;
    const result = await run(
      [...APPLY, '--max', '100'],
      deps(w.client, { stopped: () => calls++ >= 1 }),
    );
    expect(result.totals).toMatchObject({ chunks: 1, sent: 25, stopReason: 'stopped' });
  });

  it('a refused chunk aborts with the error key and status only', async () => {
    const w = fakeWorld();
    w.client.claimSend = () =>
      Promise.reject(
        new LaunchAbort(
          'claim-send refused the chunk',
          ['edgeErrors.errors.forbidden', 'HTTP 403'],
          403,
        ),
      );
    await expect(run(APPLY, deps(w.client))).rejects.toMatchObject({
      details: ['edgeErrors.errors.forbidden', 'HTTP 403'],
    });
  });
});
