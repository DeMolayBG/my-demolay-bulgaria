import { describe, expect, it, vi } from 'vitest';

import {
  base64UrlDecode,
  base64UrlEncode,
  encryptPayload,
  outcomeOf,
  sendPush,
  vapidAuthorization,
  type VapidKeys,
} from './webPush.ts';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

async function p256Pair(usage: 'ECDH' | 'ECDSA') {
  return (await crypto.subtle.generateKey(
    { name: usage, namedCurve: 'P-256' },
    true,
    usage === 'ECDH' ? ['deriveBits'] : ['sign', 'verify'],
  )) as CryptoKeyPair;
}

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number) {
  const key = await crypto.subtle.importKey('raw', ikm.slice(), 'HKDF', false, ['deriveBits']);
  return new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt: salt.slice(), info: info.slice() },
      key,
      length * 8,
    ),
  );
}

/** The browser's side of RFC 8291: what a service worker would read. */
async function decrypt(body: Uint8Array, ua: CryptoKeyPair, authSecret: Uint8Array) {
  const salt = body.slice(0, 16);
  const idLength = body[20] ?? 0;
  const asPublic = body.slice(21, 21 + idLength);
  const ciphertext = body.slice(21 + idLength);
  const uaPublic = new Uint8Array(await crypto.subtle.exportKey('raw', ua.publicKey));
  const asKey = await crypto.subtle.importKey(
    'raw',
    asPublic,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  );
  const secret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: asKey }, ua.privateKey, 256),
  );
  const info = new Uint8Array([...encoder.encode('WebPush: info\0'), ...uaPublic, ...asPublic]);
  const ikm = await hkdf(authSecret, secret, info, 32);
  const cek = await hkdf(salt, ikm, encoder.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, encoder.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
  const plain = new Uint8Array(
    await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, key, ciphertext),
  );
  expect(plain.at(-1)).toBe(2);
  return decoder.decode(plain.slice(0, -1));
}

async function subscriber() {
  const ua = await p256Pair('ECDH');
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const p256dh = base64UrlEncode(
    new Uint8Array(await crypto.subtle.exportKey('raw', ua.publicKey)),
  );
  return {
    ua,
    auth,
    target: { endpoint: 'https://push.example.org/send/abc', p256dh, auth: base64UrlEncode(auth) },
  };
}

async function vapidKeys(): Promise<{ keys: VapidKeys; pair: CryptoKeyPair }> {
  const pair = await p256Pair('ECDSA');
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  return {
    pair,
    keys: {
      publicKey: base64UrlEncode(raw),
      privateKey: jwk.d ?? '',
      subject: 'mailto:ops@example.org',
    },
  };
}

describe('web push (M2j.5)', () => {
  it('round-trips base64url', () => {
    const bytes = crypto.getRandomValues(new Uint8Array(65));
    expect(base64UrlDecode(base64UrlEncode(bytes))).toEqual(bytes);
  });

  it('encrypts a payload the browser can read (aes128gcm, one record)', async () => {
    const { ua, auth, target } = await subscriber();
    const body = await encryptPayload(target, encoder.encode('{"title":"Hi","link":"/news"}'));
    expect(new DataView(body.buffer, body.byteOffset).getUint32(16)).toBe(4096);
    expect(body[20]).toBe(65);
    expect(await decrypt(body, ua, auth)).toBe('{"title":"Hi","link":"/news"}');
  });

  it('signs a VAPID token for the push service origin that verifies with the public key', async () => {
    const { keys, pair } = await vapidKeys();
    const header = await vapidAuthorization('https://push.example.org/send/abc', keys, 1_000);
    const match = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(header);
    expect(match).not.toBeNull();
    const [, head, body, signature, k] = match as unknown as string[];
    expect(k).toBe(keys.publicKey);
    const claims = JSON.parse(decoder.decode(base64UrlDecode(body ?? '')));
    expect(claims).toEqual({
      aud: 'https://push.example.org',
      exp: 1_000 + 43_200,
      sub: 'mailto:ops@example.org',
    });
    const ok = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      pair.publicKey,
      base64UrlDecode(signature ?? ''),
      encoder.encode(`${head}.${body}`),
    );
    expect(ok).toBe(true);
  });

  it('maps the push service answers to outcomes', () => {
    expect([201, 404, 410, 429, 503, 400, 413].map(outcomeOf)).toEqual([
      'sent',
      'gone',
      'gone',
      'transient',
      'transient',
      'permanent',
      'permanent',
    ]);
  });

  it('posts only the encrypted title and link, and treats a network failure as transient', async () => {
    const { ua, auth, target } = await subscriber();
    const { keys } = await vapidKeys();
    const fetch = vi.fn(
      async (_url: string | URL | Request, _init?: RequestInit) =>
        new Response(null, { status: 201 }),
    );
    const result = await sendPush(target, { title: 'Important post', link: '/news/1' }, keys, {
      fetch: fetch as unknown as typeof globalThis.fetch,
      nowSeconds: 1_000,
    });
    expect(result).toEqual({ outcome: 'sent', status: 201 });
    const init = fetch.mock.calls[0]?.[1] as RequestInit;
    expect((init.headers as Record<string, string>)['Content-Encoding']).toBe('aes128gcm');
    const sent = JSON.parse(await decrypt(new Uint8Array(init.body as ArrayBuffer), ua, auth));
    expect(sent).toEqual({ title: 'Important post', link: '/news/1' });

    const failing = vi.fn(async () => {
      throw new Error('offline');
    });
    const failed = await sendPush(target, { title: 't', link: '/' }, keys, {
      fetch: failing as unknown as typeof globalThis.fetch,
      nowSeconds: 1_000,
    });
    expect(failed).toEqual({ outcome: 'transient', status: null });
  });
});
