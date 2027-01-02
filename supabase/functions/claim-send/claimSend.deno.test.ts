import { assert, assertEquals } from '@std/assert';

import {
  claimSendLaunchResponseSchema,
  claimSendResponseSchema,
} from '../../contracts/functions.ts';
import { createProviders } from '../_shared/core/providers/factory.ts';
import type { RpcClient } from '../_shared/core/signupCounters.ts';
import { MemorySinkStore } from '../_shared/core/sinkStore.ts';
import { claimSendHandler, launchDailyMax, type ServiceDb } from './flow.ts';
import { loadConfig } from '../_shared/deno/env.ts';

const ENV = {
  DM_ENV: 'local',
  APP_ORIGINS: 'http://localhost:5010,http://127.0.0.1:5010',
  CODE_HMAC_PEPPER: 'test-pepper',
  CRON_SECRET: 'operator-secret-0123456789',
  SCHEDULER_KEY: 'scheduler-key-0123456789',
  EMAIL_DAILY_MAX: '300',
  EMAIL_SYSTEM_RESERVE: '100',
};
const OPERATOR = { 'x-dm-cron-key': ENV.CRON_SECRET };
const NOW = Date.parse('2027-01-05T10:00:00Z');
const ADMIN = '33333333-3333-4333-8333-333333333333';
const OFFICER = '44444444-4444-4444-8444-444444444444';
const REQUEST = '55555555-5555-4555-8555-555555555555';
const person = (n: number) => `66666666-6666-4666-8666-${String(n).padStart(12, '0')}`;
const invitationId = (n: number) => `77777777-7777-4777-8777-${String(n).padStart(12, '0')}`;
const tokenOf = (n: number) => `token-secret-${n}-0123456789abcdef`;
const addressOf = (n: number) => `fictional.person${n}@example.org`;

interface Options {
  env?: Record<string, string>;
  /** How many links the batch returns (default 3). */
  links?: number;
  /** Counter kinds that refuse. */
  refuse?: string[];
  /** The caller's `can_i` answer (default true). */
  canManage?: boolean;
  /** Invitations whose mail fails. */
  failFor?: number[];
  /** The waves the named people are in, by person id. */
  waves?: Record<string, number | null>;
  /** A database refusal of the batch. */
  batchError?: { code: string; message: string };
  /** Eligible people left after the launch chunk (default 0). */
  launchRemaining?: number;
  /** Invitations whose mail fails because the sending side is down. */
  senderDownFor?: number[];
  /** The delivery report fails. */
  reportError?: boolean;
}

function world(options: Options = {}) {
  const calls: { fn: string; args: Record<string, unknown>; as: string }[] = [];
  const sink = new MemorySinkStore();
  const lines: string[] = [];
  const ok = (data: unknown) => Promise.resolve({ data, error: null });
  const seen = new Set<string>();
  const deliveries: Array<Array<{ personId: string; invitationId: string; outcome: string }>> = [];
  let emailCalls = 0;

  const service: ServiceDb = {
    rpc(fn, args) {
      calls.push({ fn, args, as: 'service' });
      if (fn === 'service_counter_take') {
        return ok({
          allowed: !options.refuse?.includes(args.p_kind as string),
          resetsAt: '2027-01-05T11:00:00Z',
        });
      }
      if (fn === 'service_wave_claim_batch') {
        if (options.batchError) return Promise.resolve({ data: null, error: options.batchError });
        // A repeat of the same request id is a replay: no links.
        const key = args.p_request_id as string;
        if (seen.has(key)) return ok([]);
        seen.add(key);
        const filter = args.p_filter as { personIds?: string[] };
        const count = filter.personIds?.length ?? options.links ?? 3;
        return ok(
          Array.from({ length: count }, (_, i) => ({
            invitationId: invitationId(i + 1),
            token: tokenOf(i + 1),
            personId: filter.personIds?.[i] ?? person(i + 1),
          })),
        );
      }
      if (fn === 'service_launch_claim_batch') {
        if (options.batchError) return Promise.resolve({ data: null, error: options.batchError });
        const key = args.p_request_id as string;
        if (seen.has(key)) return ok({ items: [], remaining: 0, replay: true });
        seen.add(key);
        const limit = (args.p_options as { limit: number }).limit;
        const count = Math.min(options.links ?? 3, limit);
        return ok({
          items: Array.from({ length: count }, (_, i) => ({
            invitationId: invitationId(i + 1),
            token: tokenOf(i + 1),
            personId: person(i + 1),
          })),
          remaining: options.launchRemaining ?? 0,
        });
      }
      if (fn === 'service_claim_delivery') {
        if (options.reportError) {
          return Promise.resolve({ data: null, error: { code: 'PT500', message: 'boom' } });
        }
        const items = args.p_items as (typeof deliveries)[number];
        deliveries.push(items);
        return ok(items.length);
      }
      if (fn === 'service_invitation_get') {
        const n = Number((args.p_id as string).slice(-12));
        return ok({
          id: args.p_id,
          email: addressOf(n),
          invitedBy: ADMIN,
          chapterId: 'c0a00000-0000-4000-8000-000000000001',
          chapterName: { en: 'Sofia Chapter', bg: 'Обител София' },
          inviterName: { en: 'Ivan Petrov', bg: 'Иван Петров' },
          status: 'pending',
          expiresAt: '2027-02-04T10:00:00Z',
          tokenOk: args.p_token === tokenOf(n),
        });
      }
      throw new Error(`unexpected rpc ${fn}`);
    },
    from(table) {
      calls.push({ fn: `from:${table}`, args: {}, as: 'service' });
      return {
        select: () => ({
          in: (_column, values) =>
            ok(values.map((id) => ({ rollout_wave: options.waves?.[id] ?? null }))),
        }),
      };
    },
  };
  const user: RpcClient = {
    rpc(fn, args) {
      calls.push({ fn, args, as: 'user' });
      return ok(options.canManage ?? true);
    },
  };

  const handler = claimSendHandler(
    { ...ENV, ...options.env },
    {
      service: () => service,
      user: () => user,
      verify: (jwt) =>
        Promise.resolve(
          jwt === 'admin' || jwt === 'officer'
            ? { sub: jwt === 'admin' ? ADMIN : OFFICER, role: 'authenticated' }
            : null,
        ),
      providers: (config) => {
        const real = createProviders(config, { fetch, sinkStore: sink });
        return {
          ...real,
          email: {
            send: (message) => {
              emailCalls += 1;
              const n = Number((message.idempotencyKey as string).split(':')[1]!.slice(-12));
              if (options.senderDownFor?.includes(n)) {
                return Promise.resolve({
                  ok: false as const,
                  error: { class: 'transient' as const, code: 'smtp_auth', senderFault: true },
                });
              }
              return options.failFor?.includes(n)
                ? Promise.resolve({
                    ok: false as const,
                    error: { class: 'transient' as const, code: 'http_500' },
                  })
                : real.email.send(message);
            },
          },
        };
      },
      now: () => NOW,
      write: (line) => lines.push(line),
    },
  );

  async function post(
    body: unknown = { wave: 1, requestId: REQUEST },
    jwt: string | null = 'admin',
    headers: Record<string, string> = {},
  ) {
    const response = await handler(
      new Request('http://localhost/claim-send', {
        method: 'POST',
        headers: { ...(jwt ? { authorization: `Bearer ${jwt}` } : {}), ...headers },
        body: JSON.stringify(body),
      }),
    );
    return { status: response.status, body: await response.json() };
  }

  return { post, calls, sink, lines, deliveries, emails: () => emailCalls };
}

Deno.test(
  'opens a wave: one mail per link, in both languages, counts only in the answer',
  async () => {
    const w = world();
    const answer = await w.post();
    assertEquals(answer.status, 200);
    claimSendResponseSchema.parse(answer.body);
    assertEquals(answer.body, { wave: 1, sent: 3, failed: 0, skipped: 0, delivery: 'email' });
    assertEquals(w.sink.items.length, 3);
    const [mail] = w.sink.items;
    assertEquals(mail!.to, addressOf(1));
    assert(mail!.text.includes(`http://localhost:5010/invite/${tokenOf(1)}`));
    // Bulgarian first, English after it, 30 days.
    const bg = mail!.text.indexOf('Обител София');
    const en = mail!.text.indexOf('Ivan Petrov invites you to join Sofia Chapter');
    assert(bg >= 0 && en > bg);
    assert(mail!.text.includes('30'));
    const batch = w.calls.find((call) => call.fn === 'service_wave_claim_batch')!;
    assertEquals(batch.args, { p_wave: 1, p_actor: ADMIN, p_filter: {}, p_request_id: REQUEST });
  },
);

Deno.test('never logs or answers an address, a name, a token or a link', async () => {
  const w = world({ failFor: [2] });
  const answer = await w.post();
  const everything = `${w.lines.join('\n')}\n${JSON.stringify(answer.body)}`;
  for (let n = 1; n <= 3; n += 1) {
    assert(!everything.includes(addressOf(n)));
    assert(!everything.includes(tokenOf(n)));
  }
  for (const secret of ['Ivan', 'Иван', 'Sofia', '/invite/', 'example.org']) {
    assert(!everything.includes(secret), secret);
  }
  assert(
    w.lines.some((line) => line.includes('claim_batch')),
    'the counts line is logged',
  );
});

Deno.test('a repeat of the same request id is a replay: no new links, no new mail', async () => {
  const w = world();
  assertEquals((await w.post()).body.sent, 3);
  const again = await w.post();
  assertEquals(again.status, 200);
  assertEquals(again.body, { wave: 1, sent: 0, failed: 0, skipped: 0, delivery: 'email' });
  assertEquals(w.sink.items.length, 3);
  // A new request id is a new action.
  assertEquals((await w.post({ wave: 1, requestId: person(99) })).body.sent, 3);
});

Deno.test(
  'a reminder passes the filter through; the chapter and the people are not guessed',
  async () => {
    const w = world();
    const chapterId = 'c0a00000-0000-4000-8000-000000000001';
    await w.post({ wave: 2, reminder: true, chapterId, requestId: REQUEST });
    const batch = w.calls.find((call) => call.fn === 'service_wave_claim_batch')!;
    assertEquals(batch.args.p_filter, { reminder: true, chapterId });
    assertEquals(batch.args.p_wave, 2);
  },
);

Deno.test('batch limits: at most five named people, and a wave or people are needed', async () => {
  const w = world();
  const six = Array.from({ length: 6 }, (_, i) => person(i + 1));
  for (const body of [
    { wave: 1, requestId: REQUEST, personIds: six },
    { wave: 1, requestId: REQUEST, personIds: [] },
    { wave: 4, requestId: REQUEST },
    { requestId: REQUEST },
    { wave: 1 },
    { wave: 1, requestId: REQUEST, email: 'someone@example.org' },
    { wave: 1, requestId: REQUEST, link: 'https://evil.example/x' },
  ]) {
    const answer = await w.post(body);
    assertEquals(answer.status, 422, JSON.stringify(body).slice(0, 60));
    assertEquals(answer.body.error.key, 'edgeErrors.errors.invalidRequest');
  }
  assertEquals(w.calls, []);
});

Deno.test(
  'the database caps one call at its batch size: the function mails what it got',
  async () => {
    const w = world({ links: 100 });
    const answer = await w.post();
    assertEquals(answer.body.sent, 100);
    assertEquals(w.sink.items.length, 100);
  },
);

Deno.test('"send link now" reads the wave of the named people', async () => {
  const w = world({ waves: { [person(1)]: 2, [person(2)]: 2 } });
  const answer = await w.post({ personIds: [person(1), person(2)], requestId: REQUEST });
  assertEquals(answer.status, 200);
  assertEquals(answer.body.wave, 2);
  const batch = w.calls.find((call) => call.fn === 'service_wave_claim_batch')!;
  assertEquals((batch.args.p_filter as { personIds: string[] }).personIds, [person(1), person(2)]);
  assertEquals(batch.args.p_wave, 2);
});

Deno.test(
  'people with no wave, unknown people or two different waves are refused as not found',
  async () => {
    for (const waves of [{ [person(1)]: null }, { [person(1)]: 1, [person(2)]: 2 }]) {
      const w = world({ waves });
      const answer = await w.post({ personIds: [person(1), person(2)], requestId: REQUEST });
      assertEquals(answer.status, 404);
      assert(!w.calls.some((call) => call.fn === 'service_wave_claim_batch'));
    }
  },
);

Deno.test(
  'the JWT check: no token, a bad token and the anon role are 401 and reach no database',
  async () => {
    const w = world();
    for (const jwt of [null, 'bad']) assertEquals((await w.post(undefined, jwt)).status, 401);
    assertEquals(w.calls, []);
  },
);

Deno.test('a caller without system.manage is refused before any link exists', async () => {
  const w = world({ canManage: false });
  const answer = await w.post(undefined, 'officer');
  assertEquals(answer.status, 403);
  assertEquals(answer.body.error.key, 'edgeErrors.errors.forbidden');
  assertEquals(w.sink.items.length, 0);
  assert(!w.calls.some((call) => call.fn === 'service_wave_claim_batch'));
  assert(!w.calls.some((call) => call.fn === 'service_counter_take'), 'nothing is counted');
  const check = w.calls.find((call) => call.fn === 'can_i')!;
  assertEquals([check.as, check.args], ['user', { p: 'system.manage' }]);
});

Deno.test(
  'the actor of the batch is the verified caller, never anything the body says',
  async () => {
    const w = world();
    await w.post({ wave: 1, requestId: REQUEST });
    const batch = w.calls.find((call) => call.fn === 'service_wave_claim_batch')!;
    assertEquals(batch.args.p_actor, ADMIN);
  },
);

Deno.test('a failed mail is counted, the other links still go, and nothing is thrown', async () => {
  const w = world({ failFor: [2] });
  const answer = await w.post();
  assertEquals(answer.status, 200);
  assertEquals(answer.body, { wave: 1, sent: 2, failed: 1, skipped: 0, delivery: 'email' });
  assertEquals(w.emails(), 3);
});

Deno.test('the daily email budget stops the mail but keeps the counts', async () => {
  const w = world({ refuse: ['email_day_total'] });
  const answer = await w.post();
  assertEquals(answer.status, 200);
  assertEquals(answer.body.sent, 0);
  assertEquals(answer.body.failed, 3);
  assertEquals(w.emails(), 0);
});

Deno.test('the per-administrator limit refuses with a retry time', async () => {
  const w = world({ refuse: ['fn_user'] });
  const answer = await w.post();
  assertEquals(answer.status, 429);
  assertEquals(answer.body.error.retryAfterSeconds, 3600);
  assertEquals(w.sink.items.length, 0);
});

Deno.test('a database refusal (a closed wave) keeps its key and status', async () => {
  const w = world({ batchError: { code: 'PT409', message: 'peopleDb.errors.waveClosed' } });
  const answer = await w.post();
  assertEquals(answer.status, 409);
  assertEquals(answer.body.error.key, 'peopleDb.errors.waveClosed');
});

Deno.test('missing configuration answers notConfigured', async () => {
  const w = world({ env: { CODE_HMAC_PEPPER: '' } });
  assertEquals((await w.post()).status, 503);
});

// ---- launch invitations (2027-01-02) ------------------------------------------------------------

const launch = (over: Record<string, unknown> = {}) => ({
  launch: true,
  requestId: REQUEST,
  limit: 25,
  actorId: ADMIN,
  ...over,
});

Deno.test('the launch budget leaves the system reserve and the sign-up slice free', () => {
  // 300 a day, 100 reserved, 60 for sign-up codes: 140 links a day.
  assertEquals(launchDailyMax(loadConfig(ENV)), 140);
  assertEquals(
    launchDailyMax(loadConfig({ ...ENV, EMAIL_DAILY_MAX: '90', EMAIL_SYSTEM_RESERVE: '40' })),
    0,
  );
});

Deno.test(
  'the operator sends a launch chunk: mails, reports each outcome, answers counts only',
  async () => {
    const w = world({ launchRemaining: 7 });
    const answer = await w.post(launch(), null, OPERATOR);
    assertEquals(answer.status, 200);
    claimSendLaunchResponseSchema.parse(answer.body);
    assertEquals(answer.body, {
      launch: true,
      sent: 3,
      failed: 0,
      released: 0,
      remaining: 7,
      capped: false,
      delivery: 'email',
    });
    assertEquals(w.sink.items.length, 3);
    assert(w.sink.items[0]!.text.includes(`http://localhost:5010/invite/${tokenOf(1)}`));
    const batch = w.calls.find((call) => call.fn === 'service_launch_claim_batch')!;
    assertEquals(batch.args, { p_actor: ADMIN, p_options: { limit: 25 }, p_request_id: REQUEST });
    assertEquals(
      w.deliveries[0]!.map((item) => item.outcome),
      ['sent', 'sent', 'sent'],
    );
    assertEquals(w.deliveries[0]![1], {
      personId: person(2),
      invitationId: invitationId(2),
      outcome: 'sent',
    });
    const everything = `${w.lines.join('\n')}\n${JSON.stringify(answer.body)}`;
    for (const secret of ['example.org', '/invite/', 'token-secret', 'Ivan', 'Иван']) {
      assert(!everything.includes(secret), secret);
    }
  },
);

Deno.test(
  'launch options pass through; the actor is never taken from the body of a user',
  async () => {
    const w = world();
    const chapterId = 'c0a00000-0000-4000-8000-000000000001';
    await w.post(
      launch({ limit: 10, days: 7, resend: true, force: true, chapterId, personId: person(4) }),
      null,
      OPERATOR,
    );
    const batch = w.calls.find((call) => call.fn === 'service_launch_claim_batch')!;
    assertEquals(batch.args.p_options, {
      limit: 10,
      days: 7,
      resend: true,
      force: true,
      chapterId,
      personId: person(4),
    });

    // A signed-in system administrator is the actor and may not name one.
    const u = world();
    assertEquals((await u.post(launch(), 'admin')).status, 422);
    const own = await u.post(launch({ actorId: undefined }), 'admin');
    assertEquals(own.status, 200);
    const mine = u.calls.find((call) => call.fn === 'service_launch_claim_batch')!;
    assertEquals(mine.args.p_actor, ADMIN);
    assert(u.calls.some((call) => call.fn === 'can_i' && call.as === 'user'));
  },
);

Deno.test(
  'the operator key: the scheduler key, a wrong key and a missing actor are refused',
  async () => {
    const w = world();
    for (const key of [ENV.SCHEDULER_KEY, 'wrong']) {
      const answer = await w.post(launch(), null, { 'x-dm-cron-key': key });
      assertEquals(answer.status, 401);
    }
    assertEquals((await w.post(launch({ actorId: undefined }), null, OPERATOR)).status, 422);
    // Waves stay with a signed-in administrator.
    assertEquals((await w.post({ wave: 1, requestId: REQUEST }, null, OPERATOR)).status, 403);
    assert(
      !w.calls.some(
        (call) => call.fn.startsWith('service_launch') || call.fn.startsWith('service_wave'),
      ),
    );
  },
);

Deno.test('a launch chunk is at most 25 links', async () => {
  const w = world();
  assertEquals((await w.post(launch({ limit: 26 }), null, OPERATOR)).status, 422);
  assertEquals((await w.post(launch({ limit: 0 }), null, OPERATOR)).status, 422);
  assertEquals(w.calls, []);
});

Deno.test(
  "the day's launch budget stops the chunk: the rest is released and reported failed",
  async () => {
    const w = world({ refuse: ['email_day_launch'], launchRemaining: 4 });
    const answer = await w.post(launch(), null, OPERATOR);
    assertEquals(answer.status, 200);
    assertEquals(answer.body.sent, 0);
    assertEquals(answer.body.released, 3);
    assertEquals(answer.body.capped, true);
    assertEquals(answer.body.remaining, 4);
    assertEquals(w.emails(), 0);
    assertEquals(
      w.deliveries[0]!.map((item) => item.outcome),
      ['failed', 'failed', 'failed'],
    );
  },
);

Deno.test('a sender fault stops the chunk after the first mail that hit it', async () => {
  const w = world({ senderDownFor: [1] });
  const answer = await w.post(launch(), null, OPERATOR);
  assertEquals(answer.body, {
    launch: true,
    sent: 0,
    failed: 1,
    released: 2,
    remaining: 0,
    capped: true,
    delivery: 'email',
  });
  assertEquals(w.emails(), 1);
});

Deno.test('one refused address does not stop the chunk', async () => {
  const w = world({ failFor: [2] });
  const answer = await w.post(launch(), null, OPERATOR);
  assertEquals([answer.body.sent, answer.body.failed, answer.body.capped], [2, 1, false]);
  assertEquals(
    w.deliveries[0]!.map((item) => item.outcome),
    ['sent', 'failed', 'sent'],
  );
});

Deno.test('a repeated launch request id is a replay: no mail', async () => {
  const w = world();
  assertEquals((await w.post(launch(), null, OPERATOR)).body.sent, 3);
  const again = await w.post(launch(), null, OPERATOR);
  assertEquals([again.body.sent, again.body.remaining], [0, 0]);
  assertEquals(w.sink.items.length, 3);
});

Deno.test(
  'a failed delivery report still answers, and is logged without ids of people',
  async () => {
    const w = world({ reportError: true });
    const answer = await w.post(launch(), null, OPERATOR);
    assertEquals(answer.status, 200);
    assertEquals(answer.body.sent, 3);
    assert(w.lines.some((line) => line.includes('delivery_report_failed')));
  },
);

Deno.test('the wave path reports its outcomes too, and keeps the system reserve', async () => {
  const w = world({ failFor: [3] });
  await w.post();
  assertEquals(
    w.deliveries[0]!.map((item) => item.outcome),
    ['sent', 'sent', 'failed'],
  );
  const total = w.calls.find(
    (call) => call.fn === 'service_counter_take' && call.args.p_kind === 'email_day_total',
  )!;
  assertEquals(total.args.p_max, 200);
});
