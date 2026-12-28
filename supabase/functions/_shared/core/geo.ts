/**
 * The self-hosted geo database of the usage analytics (M2g.7, spike S2): a compact binary file built
 * by `scripts/build-geo-db.mjs` from the DB-IP "IP to City Lite" CSV (CC BY 4.0) and stored in the
 * private Storage bucket `geo`. Nothing is downloaded by the app or the function, and no third-party
 * geolocation API is ever called. Pure TypeScript with erasable syntax only (Node imports it too).
 *
 * Layout (big-endian):
 *   "DMGEO1\0\0"                      8-byte magic
 *   u32 n, then n bytes of UTF-8 JSON  { source, version, locations: [[country, region, city, lat, lon], ...] }
 *   u32 c4, then c4 x (u32 start, u32 end, u32 location)          IPv4 ranges, sorted, not overlapping
 *   u32 c6, then c6 x (16 B start, 16 B end, u32 location)        IPv6 ranges, sorted, not overlapping
 * Coordinates are stored rounded to two decimals, as `internal.usage_record_session` keeps them.
 */
import { compareIp, isPrivateIp, parseIp, type IpBytes } from './ip.ts';

export const GEO_MAGIC = 'DMGEO1\0\0';
export const GEO_BUCKET = 'geo';
export const GEO_OBJECT = 'geo.bin';

/** [country code, region, city, latitude, longitude]; the strings may be empty. */
export type GeoLocation = [string, string, string, number | null, number | null];

export interface GeoRange {
  start: IpBytes;
  end: IpBytes;
  location: number;
}

export interface GeoSource {
  source: string;
  version: string;
  locations: GeoLocation[];
  v4: GeoRange[];
  v6: GeoRange[];
}

export interface GeoAnswer {
  country_code: string | null;
  region: string | null;
  city: string | null;
  lat: number | null;
  lon: number | null;
}

export class GeoFormatError extends Error {}

const round2 = (value: number | null): number | null =>
  value === null || !Number.isFinite(value) ? null : Math.round(value * 100) / 100;

/** Writes the file. Ranges are sorted here; adjacent ranges with the same location are merged. */
export function encodeGeo(source: GeoSource): Uint8Array {
  const merge = (ranges: GeoRange[], width: number): GeoRange[] => {
    const sorted = [...ranges].sort((a, b) => compareIp(a.start, b.start));
    const out: GeoRange[] = [];
    for (const range of sorted) {
      if (range.start.length !== width || range.end.length !== width) continue;
      const last = out.at(-1);
      if (last && compareIp(range.start, last.end) <= 0) {
        throw new GeoFormatError('overlapping ranges');
      }
      if (last && last.location === range.location && isNext(last.end, range.start)) {
        last.end = range.end;
      } else {
        out.push({ ...range });
      }
    }
    return out;
  };
  const v4 = merge(source.v4, 4);
  const v6 = merge(source.v6, 16);
  const json = new TextEncoder().encode(
    JSON.stringify({
      source: source.source,
      version: source.version,
      locations: source.locations.map(([c, r, city, lat, lon]) => [
        c,
        r,
        city,
        round2(lat),
        round2(lon),
      ]),
    }),
  );
  const size = 8 + 4 + json.length + 4 + v4.length * 12 + 4 + v6.length * 36;
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  out.set(new TextEncoder().encode(GEO_MAGIC), 0);
  let at = 8;
  view.setUint32(at, json.length);
  out.set(json, at + 4);
  at += 4 + json.length;
  view.setUint32(at, v4.length);
  at += 4;
  for (const range of v4) {
    out.set(range.start, at);
    out.set(range.end, at + 4);
    view.setUint32(at + 8, range.location);
    at += 12;
  }
  view.setUint32(at, v6.length);
  at += 4;
  for (const range of v6) {
    out.set(range.start, at);
    out.set(range.end, at + 16);
    view.setUint32(at + 32, range.location);
    at += 36;
  }
  return out;
}

/** True when `b` is `a + 1`. */
function isNext(a: IpBytes, b: IpBytes): boolean {
  const next = a.slice();
  for (let i = next.length - 1; i >= 0; i -= 1) {
    if ((next[i] ?? 0) < 255) {
      next[i] = (next[i] ?? 0) + 1;
      return compareIp(next, b) === 0;
    }
    next[i] = 0;
  }
  return false;
}

/** A loaded database: lookups read the file's bytes in place (no per-range objects). */
export interface GeoDatabase {
  source: string;
  version: string;
  lookup(address: string | null | undefined): GeoAnswer | null;
}

export function decodeGeo(bytes: Uint8Array): GeoDatabase {
  const fail = () => new GeoFormatError('not a DMGEO1 file');
  if (bytes.length < 20 || new TextDecoder().decode(bytes.subarray(0, 8)) !== GEO_MAGIC) {
    throw fail();
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 8;
  const jsonLength = view.getUint32(at);
  at += 4;
  if (at + jsonLength + 8 > bytes.length) throw fail();
  let meta: { source?: unknown; version?: unknown; locations?: unknown };
  try {
    meta = JSON.parse(new TextDecoder().decode(bytes.subarray(at, at + jsonLength))) as typeof meta;
  } catch {
    throw fail();
  }
  if (
    typeof meta.source !== 'string' ||
    typeof meta.version !== 'string' ||
    !Array.isArray(meta.locations)
  ) {
    throw fail();
  }
  const locations = meta.locations as GeoLocation[];
  at += jsonLength;
  const count4 = view.getUint32(at);
  const base4 = at + 4;
  at = base4 + count4 * 12;
  if (at + 4 > bytes.length) throw fail();
  const count6 = view.getUint32(at);
  const base6 = at + 4;
  if (base6 + count6 * 36 !== bytes.length) throw fail();

  const search = (ip: IpBytes, base: number, count: number, width: number): number | null => {
    const stride = width * 2 + 4;
    let low = 0;
    let high = count - 1;
    while (low <= high) {
      const mid = (low + high) >> 1;
      const offset = base + mid * stride;
      if (compareIp(ip, bytes.subarray(offset, offset + width)) < 0) {
        high = mid - 1;
      } else if (compareIp(ip, bytes.subarray(offset + width, offset + 2 * width)) > 0) {
        low = mid + 1;
      } else {
        return view.getUint32(offset + 2 * width);
      }
    }
    return null;
  };

  return {
    source: meta.source,
    version: meta.version,
    lookup(address) {
      const ip = parseIp(address);
      if (!ip || isPrivateIp(ip)) return null;
      const index = ip.length === 4 ? search(ip, base4, count4, 4) : search(ip, base6, count6, 16);
      const location = index === null ? undefined : locations[index];
      if (!location) return null;
      const [country, region, city, lat, lon] = location;
      return {
        country_code: /^[A-Z]{2}$/.test(country) && country !== 'ZZ' ? country : null,
        region: region || null,
        city: city || null,
        lat: round2(lat),
        lon: round2(lon),
      };
    },
  };
}
