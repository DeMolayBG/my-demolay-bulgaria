import { describe, expect, it } from 'vitest';

import { decodeGeo, encodeGeo, GeoFormatError, type GeoSource } from './geo.ts';
import { isPrivateIp, parseIp } from './ip.ts';

const ip = (text: string) => {
  const bytes = parseIp(text);
  if (!bytes) throw new Error(text);
  return bytes;
};

/** Fictional ranges in the documentation blocks (RFC 5737 and RFC 3849) and two made-up places. */
const SOURCE: GeoSource = {
  source: 'Test fixture (fictional ranges)',
  version: '2026-12',
  locations: [
    ['BG', 'Fictional Province', 'Testgrad', 42.123456, 23.987654],
    ['DE', '', 'Beispielstadt', 52.5, 13.4],
    ['ZZ', '', '', null, null],
  ],
  v4: [
    { start: ip('198.51.100.0'), end: ip('198.51.100.127'), location: 1 },
    { start: ip('192.0.2.0'), end: ip('192.0.2.127'), location: 0 },
    { start: ip('192.0.2.128'), end: ip('192.0.2.255'), location: 0 },
    { start: ip('203.0.113.0'), end: ip('203.0.113.255'), location: 2 },
  ],
  v6: [{ start: ip('2001:db8::'), end: ip('2001:db8:0:ffff:ffff:ffff:ffff:ffff'), location: 1 }],
};

describe('the self-hosted geo database', () => {
  const database = decodeGeo(encodeGeo(SOURCE));

  it('resolves IPv4 and IPv6 addresses to a rounded place', () => {
    expect(database.lookup('192.0.2.200')).toEqual({
      country_code: 'BG',
      region: 'Fictional Province',
      city: 'Testgrad',
      lat: 42.12,
      lon: 23.99,
    });
    expect(database.lookup('2001:db8::42')?.city).toBe('Beispielstadt');
    expect(database.lookup('::ffff:198.51.100.7')?.country_code).toBe('DE');
    expect([database.source, database.version]).toEqual([SOURCE.source, SOURCE.version]);
  });

  it('answers null for a private, malformed or unknown address, and for the reserved country', () => {
    for (const address of ['10.1.2.3', '192.168.0.1', '127.0.0.1', 'fd00::1', '::1', 'fe80::1']) {
      expect(database.lookup(address), address).toBeNull();
    }
    for (const address of ['', 'not an ip', '192.0.2', '192.0.2.256', '01.2.3.4', '1:2:3', null]) {
      expect(database.lookup(address), String(address)).toBeNull();
    }
    expect(database.lookup('198.51.100.200')).toBeNull();
    expect(database.lookup('203.0.113.9')?.country_code).toBeNull();
  });

  it('merges adjacent ranges of one place and refuses overlaps and foreign files', () => {
    const merged = encodeGeo(SOURCE);
    const split = encodeGeo({ ...SOURCE, v4: SOURCE.v4.slice(0, 2) });
    // The two halves of 192.0.2.0/24 are stored as one range of 12 bytes.
    expect(merged.length - split.length).toBe(12);
    expect(() =>
      encodeGeo({
        ...SOURCE,
        v4: [...SOURCE.v4, { start: ip('192.0.2.10'), end: ip('192.0.2.20'), location: 1 }],
      }),
    ).toThrow(GeoFormatError);
    expect(() => decodeGeo(new TextEncoder().encode('MMDB not ours'))).toThrow(GeoFormatError);
    expect(() => decodeGeo(merged.subarray(0, merged.length - 1))).toThrow(GeoFormatError);
  });

  it('tells private addresses from public ones', () => {
    expect(isPrivateIp(ip('100.64.0.1'))).toBe(true);
    expect(isPrivateIp(ip('172.16.5.4'))).toBe(true);
    expect(isPrivateIp(ip('192.0.2.1'))).toBe(false);
    expect(isPrivateIp(ip('2001:db8::1'))).toBe(false);
    expect(parseIp('2001:db8::1:2:3:4:5:6:7')).toBeNull();
  });
});
