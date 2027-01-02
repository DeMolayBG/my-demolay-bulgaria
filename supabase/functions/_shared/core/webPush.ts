/**
 * Web Push with VAPID (RFC 8292) and the aes128gcm payload encryption (RFC 8291, RFC 8188), on Web
 * Crypto only, so it runs in Deno and in the Node tests alike. M2j.5: the payload carries a title in
 * the reader's language and a link path, never a body, a name, a chapter or other personal data.
 */

const encoder = new TextEncoder();

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlDecode(text: string): Uint8Array {
  const normal = text.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normal + '='.repeat((4 - (normal.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/** Web Crypto wants an ArrayBuffer-backed view; copying settles the typing across runtimes. */
const buf = (bytes: Uint8Array): ArrayBuffer => bytes.slice().buffer;

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number) {
  const key = await crypto.subtle.importKey('raw', buf(ikm), 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: buf(salt), info: buf(info) },
    key,
    length * 8,
  );
  return new Uint8Array(bits);
}

export interface VapidKeys {
  /** base64url of the uncompressed P-256 public point (65 bytes). */
  publicKey: string;
  /** base64url of the 32-byte private scalar. */
  privateKey: string;
  /** `mailto:` or `https:` contact of the sender. */
  subject: string;
}

/** The ES256 signing key from the two base64url strings the operator sets. */
function vapidSigningKey(keys: VapidKeys): Promise<CryptoKey> {
  const point = base64UrlDecode(keys.publicKey);
  if (point.length !== 65 || point[0] !== 4)
    throw new Error('VAPID public key is not a P-256 point');
  const jwk: JsonWebKey = {
    kty: 'EC',
    crv: 'P-256',
    x: base64UrlEncode(point.slice(1, 33)),
    y: base64UrlEncode(point.slice(33, 65)),
    d: keys.privateKey,
    ext: false,
  };
  return crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, [
    'sign',
  ]);
}

/** `Authorization: vapid t=<jwt>, k=<public key>` for one push service origin, valid 12 hours. */
export async function vapidAuthorization(
  endpoint: string,
  keys: VapidKeys,
  nowSeconds: number,
): Promise<string> {
  const header = base64UrlEncode(encoder.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = base64UrlEncode(
    encoder.encode(
      JSON.stringify({
        aud: new URL(endpoint).origin,
        exp: nowSeconds + 12 * 60 * 60,
        sub: keys.subject,
      }),
    ),
  );
  const unsigned = `${header}.${claims}`;
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    await vapidSigningKey(keys),
    buf(encoder.encode(unsigned)),
  );
  return `vapid t=${unsigned}.${base64UrlEncode(new Uint8Array(signature))}, k=${keys.publicKey}`;
}

export interface PushTarget {
  endpoint: string;
  /** base64url of the browser's P-256 public key. */
  p256dh: string;
  /** base64url of the browser's 16-byte auth secret. */
  auth: string;
}

/** The aes128gcm body of one message (a single record). `salt` and `serverKeys` are for the tests. */
export async function encryptPayload(
  target: Pick<PushTarget, 'p256dh' | 'auth'>,
  plaintext: Uint8Array,
  options: { salt?: Uint8Array; serverKeys?: CryptoKeyPair } = {},
): Promise<Uint8Array> {
  const uaPublic = base64UrlDecode(target.p256dh);
  const authSecret = base64UrlDecode(target.auth);
  const serverKeys =
    options.serverKeys ??
    (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']));
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', serverKeys.publicKey));
  const uaKey = await crypto.subtle.importKey(
    'raw',
    buf(uaPublic),
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  );
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, serverKeys.privateKey, 256),
  );
  const keyInfo = concat(encoder.encode('WebPush: info\0'), uaPublic, asPublic);
  const ikm = await hkdf(authSecret, ecdhSecret, keyInfo, 32);
  const salt = options.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, encoder.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, encoder.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', buf(cek), 'AES-GCM', false, ['encrypt']);
  // One record: the text, then the delimiter 0x02 of the last record.
  const record = concat(plaintext, new Uint8Array([2]));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: buf(nonce) }, key, buf(record)),
  );
  const recordSize = new Uint8Array(4);
  new DataView(recordSize.buffer).setUint32(0, 4096);
  return concat(salt, recordSize, new Uint8Array([asPublic.length]), asPublic, ciphertext);
}

/** What the service worker receives. Only these two fields, by the payload rule. */
export interface PushPayload {
  title: string;
  link: string;
}

export type PushOutcome = 'sent' | 'gone' | 'transient' | 'permanent';

/** 2xx sent; 404 and 410 the device is gone; 408, 429 and 5xx retried; any other answer is final. */
export function outcomeOf(status: number): PushOutcome {
  if (status >= 200 && status < 300) return 'sent';
  if (status === 404 || status === 410) return 'gone';
  if (status === 408 || status === 429 || status >= 500) return 'transient';
  return 'permanent';
}

/**
 * Whether the server may POST to this endpoint. Members register their own endpoints, so only a
 * public https host on the default port is reached: never an address literal, a local name or a
 * single-label host (the push services of the browsers all have public names).
 */
export function pushEndpointAllowed(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (url.protocol !== 'https:' || url.port !== '' || url.username !== '' || url.password !== '') {
    return false;
  }
  if (host.startsWith('[') || /^[0-9.]+$/.test(host) || !host.includes('.')) return false;
  return !/(^|\.)(localhost|local|internal|localdomain|home|lan)$/.test(host);
}

/** Sends one message; the push service's answer becomes an outcome (a network failure is transient). */
export async function sendPush(
  target: PushTarget,
  payload: PushPayload,
  keys: VapidKeys,
  deps: { fetch: typeof fetch; nowSeconds: number; ttlSeconds?: number },
): Promise<{ outcome: PushOutcome; status: number | null }> {
  // An endpoint the server must not reach is treated as gone: SQL deletes the device.
  if (!pushEndpointAllowed(target.endpoint)) return { outcome: 'gone', status: null };
  const body = await encryptPayload(target, encoder.encode(JSON.stringify(payload)));
  let response: Response;
  try {
    response = await deps.fetch(target.endpoint, {
      method: 'POST',
      // A push service answers itself; a redirect is never followed (it counts as a permanent failure).
      redirect: 'manual',
      headers: {
        Authorization: await vapidAuthorization(target.endpoint, keys, deps.nowSeconds),
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: String(deps.ttlSeconds ?? 24 * 60 * 60),
        Urgency: 'normal',
      },
      body: buf(body),
    });
  } catch {
    return { outcome: 'transient', status: null };
  }
  await response.body?.cancel();
  return { outcome: outcomeOf(response.status), status: response.status };
}
