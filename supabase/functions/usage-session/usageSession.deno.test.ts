import { assert, assertEquals } from '@std/assert';

import { usageSessionResponseSchema } from '../../contracts/functions.ts';
import { decodeGeo, encodeGeo } from '../_shared/core/geo.ts';
import { parseIp } from '../_shared/core/ip.ts';
import { geoLoader } from '../_shared/deno/geoStore.ts';
import { usageSessionHandler } from './flow.ts';

const ENV = { DM_ENV: 'local', APP_ORIGINS: 'http://localhost:5010' };
const USER = '33333333-3333-4333-8333-333333333333';
const SESSION = '55555555-5555-4555-8555-555555555555';
const UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';

/** Fictional ranges in the documentation blocks only. */
const GEO = encodeGeo({
  source: 'Test fixture (fictional ranges)',
  version: '2026-12',
  locations: [['BG', 'Fictional Province', 'Testgrad', 42.7, 23.32]],
  v4: [{ start: parseIp('192.0.2.0')!, end: parseIp('192.0.2.255')!, location: 0 }],
  v6: [],
});

interface Options {
  geo?: 'ok' | 'missing' | 'broken';
  authenticated?: boolean;
  rpcError?: { code: string; message: string; hint?: string };
}

function world(options: Options = {}) {
  const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const lines: string[] = [];
  const handler = usageSessionHandler(ENV, {
    service: () => ({
      rpc(fn, args) {
        calls.push({ fn, args });
        if (options.rpcError) return Promise.resolve({ data: null, error: options.rpcError });
        return Promise.resolve({ data: { sessionId: SESSION }, error: null });
      },
    }),
    verify: () =>
      Promise.resolve(
        options.authenticated === false
          ? { sub: USER, role: 'anon' }
          : { sub: USER, role: 'authenticated' },
      ),
    geo: () => {
      if (options.geo === 'missing') return Promise.resolve(null);
      if (options.geo === 'broken') return Promise.reject(new Error('corrupt'));
      return Promise.resolve(decodeGeo(GEO));
    },
    write: (line) => lines.push(line),
  });
  const call = async (headers: Record<string, string> = {}, body = '{}') => {
    const response = await handler(
      new Request('http://localhost/usage-session', {
        method: 'POST',
        headers: { authorization: 'Bearer secret-jwt', 'user-agent': UA, ...headers },
        body,
      }),
    );
    return { status: response.status, body: await response.json() };
  };
  return { call, calls, lines };
}

Deno.test(
  'stores the session with the address from the platform header and its place',
  async () => {
    const w = world();
    const { status, body } = await w.call({ 'cf-connecting-ip': '192.0.2.44' });
    assertEquals(status, 200, JSON.stringify(body));
    assertEquals(usageSessionResponseSchema.parse(body), { sessionId: SESSION });
    assertEquals(w.calls, [
      {
        fn: 'service_usage_record_session',
        args: {
          p_user: USER,
          p_ip: '192.0.2.44',
          p_country: 'BG',
          p_region: 'Fictional Province',
          p_city: 'Testgrad',
          p_lat: 42.7,
          p_lon: 23.32,
          p_ua_family: 'Safari · iOS',
          p_device: 'phone',
        },
      },
    ]);
  },
);

Deno.test('an address in the body is never read', async () => {
  const w = world();
  await w.call({}, JSON.stringify({ ip: '192.0.2.44', city: 'Elsewhere', userId: 'someone' }));
  assertEquals(w.calls[0]?.args.p_ip, null);
  assertEquals(w.calls[0]?.args.p_city, null);
  assertEquals(w.calls[0]?.args.p_user, USER);
});

Deno.test('x-forwarded-for, which the caller can write, is not believed by default', async () => {
  const w = world();
  await w.call({ 'x-forwarded-for': '192.0.2.44' });
  assertEquals(w.calls[0]?.args.p_ip, null);
});

Deno.test('a missing or broken geo database stores the session without a place', async () => {
  for (const geo of ['missing', 'broken'] as const) {
    const w = world({ geo });
    const { status } = await w.call({ 'cf-connecting-ip': '192.0.2.44' });
    assertEquals(status, 200);
    assertEquals(w.calls[0]?.args.p_ip, '192.0.2.44');
    assertEquals([w.calls[0]?.args.p_country, w.calls[0]?.args.p_city], [null, null]);
  }
});

Deno.test('an anonymous or anon-key call is refused before the database', async () => {
  const anon = world({ authenticated: false });
  assertEquals((await anon.call()).status, 401);
  const none = world();
  const response = await usageSessionHandler(ENV, {
    service: () => ({ rpc: () => Promise.resolve({ data: null, error: null }) }),
    verify: () => Promise.resolve(null),
    geo: () => Promise.resolve(null),
  })(new Request('http://localhost/usage-session', { method: 'POST', body: '{}' }));
  assertEquals(response.status, 401);
  assertEquals([anon.calls.length, none.calls.length], [0, 0]);
});

Deno.test('a refusal of the database (an inactive account) answers with its status', async () => {
  const w = world({
    rpcError: { code: 'PT403', message: 'usageDb.errors.forbidden', hint: 'account_inactive' },
  });
  const { status, body } = await w.call({ 'cf-connecting-ip': '192.0.2.44' });
  assertEquals(status, 403);
  assertEquals(body.error.key, 'usageDb.errors.forbidden');
});

Deno.test('no log line holds the address, the place or the user agent', async () => {
  const w = world({ geo: 'broken' });
  await w.call({ 'cf-connecting-ip': '192.0.2.44' });
  const ok = world();
  await ok.call({ 'cf-connecting-ip': '192.0.2.44' });
  const text = [...w.lines, ...ok.lines].join('\n');
  assert(text.length > 0);
  for (const leak of ['192.0.2.44', 'Testgrad', 'Fictional', 'iPhone', 'Safari']) {
    assert(!text.includes(leak), leak);
  }
});

Deno.test(
  'the geo loader reads the bucket once, and retries a missing file only later',
  async () => {
    let downloads = 0;
    let clock = 0;
    let stored: Uint8Array | null = null;
    const load = geoLoader(
      () => ({
        storage: {
          from: () => ({
            download: () => {
              downloads += 1;
              return Promise.resolve(
                stored
                  ? { data: new Blob([stored.slice()]), error: null }
                  : { data: null, error: { message: 'not found' } },
              );
            },
          }),
        },
      }),
      () => clock,
    );
    clock = 20 * 60 * 1000;
    assertEquals(await load(), null);
    stored = GEO;
    assertEquals(await load(), null, 'within ten minutes of a miss nothing is downloaded');
    assertEquals(downloads, 1);
    clock += 11 * 60 * 1000;
    const database = await load();
    assertEquals(database?.lookup('192.0.2.1')?.city, 'Testgrad');
    await load();
    assertEquals(downloads, 2, 'a loaded database is kept');
  },
);
