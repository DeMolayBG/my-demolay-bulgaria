import { assertEquals } from '@std/assert';

import { pushSendResponseSchema } from '../../contracts/functions.ts';
import type { PushClaimRow } from '../../contracts/engagement.ts';
import { base64UrlEncode } from '../_shared/core/webPush.ts';
import pushBg from '../_shared/templates/push.bg.json' with { type: 'json' };
import pushEn from '../_shared/templates/push.en.json' with { type: 'json' };
import { pushSendHandler, type Database } from './handler.ts';
import { linkPath } from './worker.ts';

let serial = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++serial).padStart(12, '0')}`;

async function vapid() {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair;
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  return { VAPID_PUBLIC_KEY: base64UrlEncode(raw), VAPID_PRIVATE_KEY: jwk.d ?? '' };
}

async function device(): Promise<Pick<PushClaimRow, 'p256dh' | 'auth'>> {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
    'deriveBits',
  ])) as CryptoKeyPair;
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  return {
    p256dh: base64UrlEncode(raw),
    auth: base64UrlEncode(crypto.getRandomValues(new Uint8Array(16))),
  };
}

async function row(overrides: Partial<PushClaimRow> = {}): Promise<PushClaimRow> {
  return {
    id: uuid(),
    endpoint: 'https://push.example.org/send/' + serial,
    ...(await device()),
    title_key: 'push.titles.important',
    link: '/news/a0060000-0000-4000-8000-000000000006',
    language: 'bg',
    attempts: 1,
    ...overrides,
  };
}

const baseEnv = {
  DM_ENV: 'local',
  APP_ORIGINS: 'http://localhost:5009',
  CRON_SECRET: 'test-cron',
  SCHEDULER_KEY: 'test-scheduler',
  VAPID_SUBJECT: 'mailto:ops@example.org',
};

async function setup(rows: PushClaimRow[], statuses: number[], env: Record<string, string> = {}) {
  const calls: [string, Record<string, unknown>][] = [];
  const sent: string[] = [];
  const database: Database = {
    rpc(name, args) {
      calls.push([name, args]);
      return Promise.resolve({ data: name === 'push_claim' ? rows : { ok: true }, error: null });
    },
  };
  let i = 0;
  const fetch = (url: string | URL | Request) => {
    sent.push(String(url));
    return Promise.resolve(new Response(null, { status: statuses[i++] ?? 201 }));
  };
  const run = pushSendHandler({ ...baseEnv, ...(await vapid()), ...env }, () => database, {
    fetch: fetch as typeof globalThis.fetch,
    write: () => {},
  });
  const post = (key: string | null, body = '{}') =>
    run(
      new Request('http://localhost/push-send', {
        method: 'POST',
        headers: key === null ? {} : { 'x-dm-cron-key': key },
        body,
      }),
    );
  return { calls, sent, post };
}

Deno.test('push-send refuses a caller without the cron or scheduler key', async () => {
  const { calls, post } = await setup([], []);
  assertEquals((await post(null)).status, 401);
  assertEquals((await post('wrong')).status, 401);
  assertEquals(calls.length, 0);
});

Deno.test('push-send answers 503 until the VAPID keys are set', async () => {
  const { calls, post } = await setup([], [], { VAPID_PRIVATE_KEY: '' });
  assertEquals((await post('test-scheduler')).status, 503);
  assertEquals(calls.length, 0);
});

Deno.test('push-send sends each claimed row and reports every outcome', async () => {
  const rows = [
    await row(),
    await row({ language: 'en', title_key: 'push.titles.events' }),
    await row(),
    await row({ title_key: 'push.titles.unknown' }),
  ];
  const { calls, sent, post } = await setup(rows, [201, 410, 503]);
  const response = await post('test-cron', '{"limit":10}');
  assertEquals(response.status, 200);
  const body = pushSendResponseSchema.parse(await response.json());
  assertEquals(body, { claimed: 4, sent: 1, gone: 1, retried: 1, failed: 1 });
  assertEquals(sent.length, 3);
  assertEquals(calls[0], ['push_claim', { p_limit: 10, p_worker: calls[0]?.[1].p_worker }]);
  const outcomes = calls.filter(([name]) => name === 'push_complete').map(([, a]) => a.p_outcome);
  assertEquals(outcomes, ['sent', 'gone', 'transient', 'permanent']);
});

Deno.test('push-send rejects an unknown request field', async () => {
  const { post } = await setup([], []);
  assertEquals((await post('test-cron', '{"limit":10,"title":"x"}')).status, 422);
});

Deno.test('the link is an app path or the home page', () => {
  assertEquals(linkPath('/events/1'), '/events/1');
  assertEquals(linkPath('//evil.example.org'), '/');
  assertEquals(linkPath('https://evil.example.org'), '/');
  assertEquals(linkPath(null), '/');
});

Deno.test(
  'a chat message goes out with the fixed title and the conversation link only (owner 2027-01-02)',
  async () => {
    const link = '/messages?c=a0060000-0000-4000-8000-000000985600';
    assertEquals(linkPath(link), link);
    assertEquals(pushBg['push.titles.chat'], 'Ново съобщение в My DeMolay');
    assertEquals(pushEn['push.titles.chat'], 'New message in My DeMolay');
    const { calls, sent, post } = await setup(
      [
        await row({ title_key: 'push.titles.chat', link }),
        await row({ language: 'en', title_key: 'push.titles.chat', link }),
      ],
      [201, 201],
    );
    const body = pushSendResponseSchema.parse(await (await post('test-cron')).json());
    assertEquals(body, { claimed: 2, sent: 2, gone: 0, retried: 0, failed: 0 });
    assertEquals(sent.length, 2);
    assertEquals(
      calls.filter(([name]) => name === 'push_complete').map(([, a]) => a.p_outcome),
      ['sent', 'sent'],
    );
  },
);
