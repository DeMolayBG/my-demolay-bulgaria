import { assert, assertEquals, assertFalse } from '@std/assert';

import {
  enquirySubmitResponseSchema,
  enquiryTokenResponseSchema,
  type EnquiryInput,
} from '../../contracts/functions.ts';
import { issueToken } from '../application-submit/flow.ts';
import { BODY_LIMIT } from '../_shared/deno/serve.ts';
import { enquirySubmitHandler, MIN_FILL_MS, TOKEN_TTL_MS } from './flow.ts';

const PEPPER = 'test-pepper';
const WEB = 'https://web.example.org';
const APP = 'https://app.example.org';
const ENV: Record<string, string> = {
  DM_ENV: 'local',
  APP_ORIGINS: APP,
  WEB_ORIGINS: `${WEB}, https://www.web.example.org`,
  CODE_HMAC_PEPPER: PEPPER,
  CLIENT_IP_HEADER: 'x-real-ip',
};
const NOW = Date.parse('2027-01-05T10:00:00Z');

const input: EnquiryInput = {
  enquirer: 'parent',
  chapterId: 'c0a00000-0000-4000-8000-000000000001',
  firstName: '  Zornitsa ',
  lastName: 'Testova',
  email: 'zornitsa.testova@example.org',
  phone: '+359 000 111 222',
  message: 'Secret words of the message',
  locale: 'bg',
  privacyAccepted: true,
};

interface Call {
  fn: string;
  args: Record<string, unknown>;
}

interface Options {
  env?: Record<string, string>;
  sqlError?: { code: string; message: string };
  counterFull?: boolean;
  human?: boolean;
}

function setup(options: Options = {}) {
  const calls: Call[] = [];
  const lines: string[] = [];
  const verified: string[] = [];
  let now = NOW;
  const service = {
    rpc(fn: string, args: Record<string, unknown>) {
      calls.push({ fn, args });
      if (fn === 'service_counter_take') {
        return Promise.resolve({
          data: { allowed: !options.counterFull, resetsAt: '2027-01-05T11:00:00Z' },
          error: null,
        });
      }
      if (options.sqlError) return Promise.resolve({ data: null, error: options.sqlError });
      return Promise.resolve({ data: { received: true }, error: null });
    },
  };
  const handler = enquirySubmitHandler(
    { ...ENV, ...options.env },
    {
      service: () => service,
      now: () => now,
      write: (line) => lines.push(line),
      fetch: (_url, init) => {
        verified.push(String(init.body));
        return Promise.resolve(Response.json({ success: options.human ?? true }));
      },
    },
  );
  async function post(body: unknown, origin: string | null = WEB) {
    const response = await handler(
      new Request('http://localhost/enquiry-submit', {
        method: 'POST',
        headers: { 'x-real-ip': '192.0.2.1', ...(origin !== null && { origin }) },
        body: typeof body === 'string' ? body : JSON.stringify(body),
      }),
    );
    return { status: response.status, headers: response.headers, body: await response.json() };
  }
  /** A token, then the wait a person would make, then the form. */
  async function submit(extra: Record<string, unknown> = {}, wait = MIN_FILL_MS) {
    const issued = await post({ action: 'token' });
    now += wait;
    return post({ action: 'submit', token: issued.body.token, website: '', input, ...extra });
  }
  const sent = () => calls.filter((call) => call.fn === 'service_enquiry_submit');
  return { calls, lines, verified, post, submit, sent };
}

const assertRefused = (answer: { status: number; body: { error?: { key: string } } }) => {
  assertEquals(answer.status, 422);
  assertEquals(answer.body, {
    error: { status: 422, key: 'edgeErrors.errors.invalidRequest' },
  } as never);
};

Deno.test(
  'the token answer carries under14 and counts the address under its own name',
  async () => {
    const run = setup();
    const { status, headers, body } = await run.post({ action: 'token' });
    assertEquals(status, 200);
    assert(enquiryTokenResponseSchema.safeParse(body).success);
    assertEquals(body.under14, true);
    assertEquals(headers.get('access-control-allow-origin'), WEB);
    assertEquals(
      run.calls.map((call) => call.fn),
      ['service_counter_take'],
    );
  },
);

Deno.test('submit sends the trimmed form and a hashed client to SQL', async () => {
  const run = setup();
  const { status, body } = await run.submit();
  assertEquals(status, 200);
  assert(enquirySubmitResponseSchema.safeParse(body).success);
  const [call] = run.sent();
  assertEquals((call!.args.p_input as Record<string, unknown>).firstName, 'Zornitsa');
  assert(/^[0-9a-f]{64}$/.test(call!.args.p_client_hash as string));
  assertFalse(JSON.stringify(run.calls).includes('192.0.2.1'));
});

Deno.test('a fast, old, forged or foreign token and a filled honeypot get one answer', async () => {
  const fast = setup();
  assertRefused(await fast.submit({}, MIN_FILL_MS - 1));
  const old = setup();
  assertRefused(await old.submit({}, TOKEN_TTL_MS + 1));
  const honeypot = setup();
  assertRefused(await honeypot.submit({ website: 'http://spam.example.org' }));
  const forged = setup();
  assertRefused(await forged.submit({ token: `${NOW}.${'0'.repeat(64)}` }));
  // The token of the membership application does not open this form.
  const foreign = setup();
  assertRefused(await foreign.submit({ token: await issueToken(PEPPER, NOW) }));
  for (const run of [fast, old, honeypot, forged, foreign]) assertEquals(run.sent(), []);
  assert((await setup().submit({}, TOKEN_TTL_MS)).status === 200);
});

Deno.test('Turnstile: verified when on, and a failure gets the same answer', async () => {
  const env = { TURNSTILE_SECRET_KEY: 'secret-key' };
  const passed = setup({ env });
  assertEquals((await passed.submit({ turnstileToken: 'solved' })).status, 200);
  assert(passed.verified[0]?.includes('response=solved'));

  const failed = setup({ env, human: false });
  assertRefused(await failed.submit({ turnstileToken: 'wrong' }));
  const missing = setup({ env });
  assertRefused(await missing.submit());
  assertEquals(failed.sent(), []);
  assertEquals(missing.sent(), []);
});

Deno.test('production without Turnstile hands out no token', async () => {
  const run = setup({ env: { DM_ENV: 'production' } });
  const { status, body } = await run.post({ action: 'token' });
  assertEquals(status, 503);
  assertEquals(body.error.key, 'edgeErrors.errors.notConfigured');
  assertEquals(run.calls, []);
});

Deno.test('ENQUIRY_UNDER_14: off in production unless set, and off refuses 12 or 13', async () => {
  const production = { DM_ENV: 'production', TURNSTILE_DISABLED: 'true' };
  const under14 = async (env: Record<string, string>) =>
    (await setup({ env }).post({ action: 'token' })).body.under14;
  assertEquals(await under14(production), false);
  assertEquals(await under14({ ...production, ENQUIRY_UNDER_14: 'on' }), true);
  assertEquals(await under14({ ENQUIRY_UNDER_14: 'off' }), false);
  assertEquals(await under14({ ENQUIRY_UNDER_14: 'yes' }), false);
  assertEquals(await under14({ DM_ENV: 'staging' }), true);

  const child: EnquiryInput = {
    ...input,
    enquirer: 'young_man',
    ageBand: '12_13',
    parentEmail: 'parent@example.org',
  };
  const off = setup({ env: { ENQUIRY_UNDER_14: 'off' } });
  const refused = await off.submit({ input: child });
  assertEquals(refused.status, 422);
  assertEquals(refused.body.error.field, 'ageBand');
  assertEquals(off.sent(), []);
  assertEquals((await off.submit({ input: { ...child, ageBand: '14_17' } })).status, 200);
  assertEquals((await setup().submit({ input: child })).status, 200);
});

Deno.test('only a page of WEB_ORIGINS is answered, not the member app nor no origin', async () => {
  for (const origin of [APP, 'https://evil.example.org', 'null', null]) {
    const run = setup();
    const { status, headers, body } = await run.post({ action: 'token' }, origin);
    assertEquals(status, 403, String(origin));
    assertEquals(body.error.key, 'edgeErrors.errors.originNotAllowed');
    assertEquals(headers.get('access-control-allow-origin'), null);
    assertEquals(run.calls, []);
  }
  const unset = setup({ env: { WEB_ORIGINS: '' } });
  assertEquals((await unset.post({ action: 'token' })).status, 403);
});

Deno.test('an unknown field and a body over the limit are refused before SQL', async () => {
  const run = setup();
  for (const body of [
    { action: 'submit', token: 'x', website: '', input: { ...input, isAdmin: true } },
    { action: 'token', extra: 1 },
    'not json',
  ]) {
    assertRefused(await run.post(body));
  }
  const large = await run.post({ action: 'token', padding: 'x'.repeat(BODY_LIMIT) });
  assertEquals(large.status, 413);
  await Promise.resolve();
  assertEquals(run.calls, []);
});

Deno.test('the counter and SQL refusals keep their status and key', async () => {
  const limited = setup({ counterFull: true });
  assertEquals((await limited.post({ action: 'token' })).status, 429);
  const run = setup({ sqlError: { code: 'PT409', message: 'enquiriesDb.errors.rateLimited' } });
  const { status, body } = await run.submit();
  assertEquals(status, 409);
  assertEquals(body.error.key, 'enquiriesDb.errors.rateLimited');
});

Deno.test('nothing of the form reaches the log, whatever happens', async () => {
  const runs = [
    setup(),
    setup({ sqlError: { code: 'XX000', message: `boom ${input.email}` } }),
    setup({ env: { TURNSTILE_SECRET_KEY: 'secret-key' }, human: false }),
  ];
  for (const run of runs) await run.submit({ turnstileToken: 'turnstile-answer' });
  await setup().submit({ website: 'spam' });
  const log = runs.flatMap((run) => run.lines).join('\n');
  assert(log.includes('enquiry_submitted'));
  for (const secret of [
    'Zornitsa',
    'Testova',
    'example.org',
    '000 111',
    'Secret words',
    'turnstile-answer',
    '192.0.2.1',
  ]) {
    assertFalse(log.includes(secret), secret);
  }
});
