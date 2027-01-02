/**
 * IPv4 and IPv6 addresses as bytes, for the self-hosted geo lookup (M2g.7). Pure TypeScript with
 * erasable syntax only, so `scripts/build-geo-db.mjs` (Node) imports it as well as the functions.
 */

/** 4 bytes for IPv4, 16 for IPv6 (an IPv4-mapped IPv6 address is turned into its 4 bytes). */
export type IpBytes = Uint8Array;

function parseV4(text: string): IpBytes | null {
  const parts = text.split('.');
  if (parts.length !== 4) return null;
  const out = new Uint8Array(4);
  for (let i = 0; i < 4; i += 1) {
    const part = parts[i] ?? '';
    if (!/^\d{1,3}$/.test(part) || (part.length > 1 && part.startsWith('0'))) return null;
    const value = Number(part);
    if (value > 255) return null;
    out[i] = value;
  }
  return out;
}

function parseV6(text: string): IpBytes | null {
  if (!/^[0-9a-fA-F:.]+$/.test(text) || text.length > 45) return null;
  const halves = text.split('::');
  if (halves.length > 2) return null;
  const groups = (half: string): number[] | null => {
    if (half === '') return [];
    const out: number[] = [];
    const parts = half.split(':');
    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i] ?? '';
      if (i === parts.length - 1 && part.includes('.')) {
        const v4 = parseV4(part);
        if (!v4) return null;
        out.push(((v4[0] ?? 0) << 8) | (v4[1] ?? 0), ((v4[2] ?? 0) << 8) | (v4[3] ?? 0));
        continue;
      }
      if (!/^[0-9a-fA-F]{1,4}$/.test(part)) return null;
      out.push(parseInt(part, 16));
    }
    return out;
  };
  const head = groups(halves[0] ?? '');
  const tail = halves.length === 2 ? groups(halves[1] ?? '') : [];
  if (!head || !tail) return null;
  const missing = 8 - head.length - tail.length;
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null;
  const all = [...head, ...new Array<number>(halves.length === 2 ? missing : 0).fill(0), ...tail];
  const out = new Uint8Array(16);
  all.forEach((group, i) => {
    out[i * 2] = group >> 8;
    out[i * 2 + 1] = group & 0xff;
  });
  // ::ffff:a.b.c.d is an IPv4 address.
  if (out.subarray(0, 10).every((b) => b === 0) && out[10] === 0xff && out[11] === 0xff) {
    return out.slice(12);
  }
  return out;
}

/** The bytes of an address, or null for anything that is not exactly one address. */
export function parseIp(text: string | null | undefined): IpBytes | null {
  const value = (text ?? '').trim();
  if (value === '' || value.length > 45) return null;
  return value.includes(':') ? parseV6(value) : parseV4(value);
}

/**
 * The key a per-address limit counts under. An IPv4 address is kept as it is. An IPv6 address
 * becomes its /64 network: one subscriber or host is normally given a whole /64, so counting single
 * IPv6 addresses would let one caller take a new address for every request. An IPv4-mapped IPv6
 * address counts as its IPv4 address. Text that is not one address comes back trimmed.
 */
export function ipRateKey(text: string): string {
  const bytes = parseIp(text);
  if (!bytes) return text.trim();
  if (bytes.length === 4) return Array.from(bytes).join('.');
  const groups: string[] = [];
  for (let i = 0; i < 8; i += 2) {
    groups.push((((bytes[i] ?? 0) << 8) | (bytes[i + 1] ?? 0)).toString(16));
  }
  return `${groups.join(':')}::/64`;
}

/** Byte-wise comparison of two addresses of the same family. */
export function compareIp(a: IpBytes, b: IpBytes): number {
  for (let i = 0; i < a.length; i += 1) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/**
 * True for addresses no geo database places: private, loopback, link-local, carrier-grade NAT,
 * unique-local IPv6, multicast and unspecified.
 */
export function isPrivateIp(ip: IpBytes): boolean {
  const [a = 0, b = 0] = ip;
  if (ip.length === 4) {
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    );
  }
  if (ip.every((byte) => byte === 0)) return true;
  if (ip.subarray(0, 15).every((byte) => byte === 0) && ip[15] === 1) return true;
  return (a & 0xfe) === 0xfc || (a === 0xfe && (b & 0xc0) === 0x80) || a === 0xff;
}
