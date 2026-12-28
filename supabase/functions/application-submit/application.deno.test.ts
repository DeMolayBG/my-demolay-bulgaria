import { assert, assertEquals, assertFalse } from '@std/assert';

import {
  applicationSubmitResponseSchema,
  applicationTokenResponseSchema,
  type ApplicationFunctionInput,
} from '../../contracts/functions.ts';
import {
  applicationSubmitHandler,
  issueToken,
  MIN_FILL_MS,
  sqlInput,
  TOKEN_TTL_MS,
  tokenOk,
} from './flow.ts';

const PEPPER = 'test-pepper';
const ENV = {
  DM_ENV: 'local',
  APP_ORIGINS: 'http://localhost:5010',
  CODE_HMAC_PEPPER: PEPPER,
  CLIENT_IP_HEADER: 'x-real-ip',
};
const NOW = Date.parse('2027-01-05T10:00:00Z');

const input: ApplicationFunctionInput = {
  chapterId: 'c0a00000-0000-4000-8000-000000000001',
  submittedBy: 'applicant',
  firstNameEn: '  Ivan ',
  lastNameEn: 'Testov',
  birthDate: '2008-05-01',
  email: 'ivan.testov@example.org',
  parents: [],
  parentConsent: false,
  privacyAccepted: true,
  beliefAnswer: 'Yes.',
  sponsorNames: ['Petar Testov'],
  masonicRelatives: [],
};

interface Call {
  fn: string;
  args: Record<string, unknown>;
}

function setup(options: { now?: number; sqlError?: { code: string; message: string } } = {}) {
  const calls: Call[] = [];
  const lines: string[] = [];
  let now = options.now ?? NOW;
  const service = {
    rpc(fn: string, args: Record<string, unknown>) {
      calls.push({ fn, args });
      if (fn === 'service_counter_take') {
        return Promise.resolve({
          data: { allowed: true, resetsAt: '2027-01-05T11:00:00Z' },
          error: null,
        });
      }
      if (options.sqlError) return Promise.resolve({ data: null, error: options.sqlError });
      return Promise.resolve({ data: { reference: 'ABCDEFGH' }, error: null });
    },
  };
  const handler = applicationSubmitHandler(ENV, {
    service: () => service,
    now: () => now,
    write: (line) => lines.push(line),
  });
  async function post(body: unknown) {
    const response = await handler(
      new Request('http://localhost/application-submit', {
        method: 'POST',
        headers: { 'x-real-ip': '192.0.2.1' },
        body: JSON.stringify(body),
      }),
    );
    return { status: response.status, body: await response.json() };
  }
  return {
    calls,
    lines,
    post,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

Deno.test('token: a signed start time that passes after the fill time only', async () => {
  const token = await issueToken(PEPPER, NOW);
  assertFalse(await tokenOk(PEPPER, token, NOW + MIN_FILL_MS - 1));
  assert(await tokenOk(PEPPER, token, NOW + MIN_FILL_MS));
  assert(await tokenOk(PEPPER, token, NOW + TOKEN_TTL_MS));
  assertFalse(await tokenOk(PEPPER, token, NOW + TOKEN_TTL_MS + 1));
  assertFalse(await tokenOk('other-pepper', token, NOW + MIN_FILL_MS));
  const [issued, signature] = token.split('.') as [string, string];
  assertFalse(await tokenOk(PEPPER, `${Number(issued) - 60_000}.${signature}`, NOW + MIN_FILL_MS));
  assertFalse(await tokenOk(PEPPER, 'not-a-token', NOW + MIN_FILL_MS));
});

Deno.test('the token action answers a token and counts the IP', async () => {
  const { post, calls } = setup();
  const { status, body } = await post({ action: 'token' });
  assertEquals(status, 200);
  assert(applicationTokenResponseSchema.safeParse(body).success);
  assertEquals(
    calls.map((c) => c.fn),
    ['service_counter_take'],
  );
});

Deno.test(
  'submit sends the trimmed form and a hashed client to SQL, and answers the reference',
  async () => {
    const run = setup();
    const { body: issued } = await run.post({ action: 'token' });
    run.advance(MIN_FILL_MS);
    const { status, body } = await run.post({
      action: 'submit',
      token: issued.token,
      website: '',
      input,
    });
    assertEquals(status, 200);
    assert(applicationSubmitResponseSchema.safeParse(body).success);
    const call = run.calls.find((c) => c.fn === 'service_application_submit');
    assert(call);
    assertEquals((call.args.p_input as Record<string, unknown>).firstNameEn, 'Ivan');
    assert(/^[0-9a-f]{64}$/.test(call.args.p_client_hash as string));
    assertFalse(JSON.stringify(call.args).includes('192.0.2.1'));
    // nothing of the form reaches the log
    const log = run.lines.join('\n');
    for (const secret of ['Testov', 'example.org', 'ABCDEFGH', '192.0.2.1']) {
      assertFalse(log.includes(secret), secret);
    }
  },
);

Deno.test('a fast form, a foreign token and a filled honeypot get the same refusal', async () => {
  const run = setup();
  const { body: issued } = await run.post({ action: 'token' });
  const fast = await run.post({ action: 'submit', token: issued.token, website: '', input });
  run.advance(MIN_FILL_MS);
  const honeypot = await run.post({
    action: 'submit',
    token: issued.token,
    website: 'http://spam.example.org',
    input,
  });
  const forged = await run.post({
    action: 'submit',
    token: `${NOW}.${'0'.repeat(64)}`,
    website: '',
    input,
  });
  for (const refused of [fast, honeypot, forged]) {
    assertEquals(refused.status, 422);
    assertEquals(refused.body.error.key, 'applyDb.errors.formExpired');
  }
  assertFalse(run.calls.some((c) => c.fn === 'service_application_submit'));
});

Deno.test('SQL refusals keep their key and status', async () => {
  const run = setup({ sqlError: { code: 'PT409', message: 'applyDb.errors.rateLimited' } });
  const { body: issued } = await run.post({ action: 'token' });
  run.advance(MIN_FILL_MS);
  const { status, body } = await run.post({
    action: 'submit',
    token: issued.token,
    website: '',
    input,
  });
  assertEquals(status, 409);
  assertEquals(body.error.key, 'applyDb.errors.rateLimited');
});

Deno.test('unknown fields of the form are refused before SQL', async () => {
  const run = setup();
  const { status } = await run.post({
    action: 'submit',
    token: 'x',
    website: '',
    input: { ...input, isAdmin: true },
  });
  assertEquals(status, 422);
  assertFalse(run.calls.some((c) => c.fn === 'service_application_submit'));
});

Deno.test('sqlInput drops the empty optional fields', () => {
  const out = sqlInput({ ...input, middleNameEn: undefined });
  assertFalse('middleNameEn' in out);
  assertEquals(out.lastNameEn, 'Testov');
});
