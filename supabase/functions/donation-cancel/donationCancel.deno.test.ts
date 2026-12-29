import { assert, assertEquals } from '@std/assert';

import {
  donationCancelResponseSchema,
  functionErrorBodySchema,
} from '../../contracts/functions.ts';
import type { Config } from '../_shared/core/config.ts';
import type { PostgrestLike } from '../_shared/core/errors.ts';
import {
  createPaymentProvider,
  disabledPaymentProvider,
  type PaymentProvider,
} from '../_shared/core/providers/payments.ts';
import type { RpcClient } from '../_shared/core/signupCounters.ts';
import { donationCancelHandler } from './flow.ts';

/** Fake values only; no network, no key. */
const ENV = {
  DM_ENV: 'local',
  APP_ORIGINS: 'http://localhost:5010',
  PAYMENTS_PROVIDER: 'sink',
  STRIPE_WEBHOOK_SECRET: 'whsec_test_local_0001',
};
const USER = '33333333-3333-4333-8333-333333333333';
const SUB = '6f1c2d3e-4a5b-4c6d-8e7f-001122334455';

function world(
  options: { provider?: (config: Config) => PaymentProvider; sqlError?: PostgrestLike } = {},
) {
  const calls: { fn: string; args: Record<string, unknown>; as: string }[] = [];
  const service: RpcClient = {
    rpc(fn, args) {
      calls.push({ fn, args, as: 'service' });
      return Promise.resolve({
        data: { subscriptionId: args.p_subscription, state: 'cancelled' },
        error: null,
      });
    },
  };
  const user: RpcClient = {
    rpc(fn, args) {
      calls.push({ fn, args, as: 'user' });
      return Promise.resolve(
        options.sqlError
          ? { data: null, error: options.sqlError }
          : { data: { subscriptionId: SUB, providerSubscriptionId: 'sub_1' }, error: null },
      );
    },
  };
  const handler = donationCancelHandler(ENV, {
    service: () => service,
    user: () => user,
    verify: (jwt) => Promise.resolve(jwt === 'good' ? { sub: USER, role: 'authenticated' } : null),
    provider:
      options.provider ??
      ((config) => createPaymentProvider(config, { fetch: () => Promise.reject() })),
    write: () => {},
  });
  const call = async (payload: unknown = { subscriptionId: SUB }, jwt: string | null = 'good') => {
    const response = await handler(
      new Request('http://kong:8000/donation-cancel', {
        method: 'POST',
        headers: { ...(jwt && { authorization: `Bearer ${jwt}` }) },
        body: JSON.stringify(payload),
      }),
    );
    return { status: response.status, body: (await response.json()) as Record<string, unknown> };
  };
  return { call, calls };
}

Deno.test(
  'reads the own donation as the caller, stops it at the provider, then records it',
  async () => {
    const stopped: string[] = [];
    const provider: PaymentProvider = {
      name: 'stripe',
      enabled: true,
      createCheckout: () => Promise.reject(new Error('not used')),
      verifyWebhook: () => Promise.resolve({ ok: false, reason: 'bad_signature' }),
      cancelSubscription: (id) => {
        stopped.push(id);
        return Promise.resolve();
      },
    };
    const w = world({ provider: () => provider });
    const { status, body } = await w.call();
    assertEquals(status, 200);
    assertEquals(donationCancelResponseSchema.parse(body), {
      subscriptionId: SUB,
      state: 'cancelled',
    });
    assertEquals(stopped, ['sub_1']);
    assertEquals(
      w.calls.map((c) => [c.fn, c.as]),
      [
        ['donation_cancel_target', 'user'],
        ['service_donation_subscription_cancel', 'service'],
      ],
    );
    assertEquals(w.calls[1]?.args, { p_subscription: SUB, p_actor: USER });
  },
);

Deno.test('a provider failure records nothing', async () => {
  const provider: PaymentProvider = {
    name: 'stripe',
    enabled: true,
    createCheckout: () => Promise.reject(new Error('not used')),
    verifyWebhook: () => Promise.resolve({ ok: false, reason: 'bad_signature' }),
    cancelSubscription: () => Promise.reject(new Error('offline')),
  };
  const w = world({ provider: () => provider });
  const { status } = await w.call();
  assert(status >= 500);
  assertEquals(
    w.calls.filter((c) => c.as === 'service'),
    [],
  );
});

Deno.test("another account's or a stopped donation is 404 and nothing is stopped", async () => {
  const w = world({ sqlError: { code: 'PT404', message: 'dbCore.errors.notFound' } });
  const { status, body } = await w.call();
  assertEquals(status, 404);
  assertEquals(functionErrorBodySchema.parse(body).error.key, 'dbCore.errors.notFound');
  assertEquals(
    w.calls.filter((c) => c.as === 'service'),
    [],
  );
});

Deno.test('with payments disabled, or without a token, nothing is read', async () => {
  const off = world({ provider: () => disabledPaymentProvider() });
  assertEquals((await off.call()).status, 409);
  assertEquals(off.calls, []);
  const anon = world();
  assertEquals((await anon.call({ subscriptionId: SUB }, null)).status, 401);
  assertEquals((await anon.call({ subscriptionId: 'x' })).status, 422);
  assertEquals(anon.calls, []);
});
