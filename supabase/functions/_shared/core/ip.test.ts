import { describe, expect, it } from 'vitest';

import { ipRateKey } from './ip.ts';

describe('ipRateKey', () => {
  it('keeps an IPv4 address', () => {
    expect(ipRateKey('192.0.2.1')).toBe('192.0.2.1');
    expect(ipRateKey(' 198.51.100.7 ')).toBe('198.51.100.7');
  });

  it('counts an IPv6 address as its /64, however it is written', () => {
    const key = '2001:db8:1:2::/64';
    expect(ipRateKey('2001:db8:1:2::1')).toBe(key);
    expect(ipRateKey('2001:db8:1:2:aaaa:bbbb:cccc:dddd')).toBe(key);
    expect(ipRateKey('2001:0DB8:0001:0002:0:0:0:ffff')).toBe(key);
    expect(ipRateKey('2001:db8:1:3::1')).not.toBe(key);
    expect(ipRateKey('::1')).toBe('0:0:0:0::/64');
  });

  it('counts an IPv4-mapped IPv6 address as the IPv4 address', () => {
    expect(ipRateKey('::ffff:192.0.2.1')).toBe('192.0.2.1');
  });

  it('returns text that is not one address trimmed', () => {
    expect(ipRateKey(' :::: ')).toBe('::::');
  });
});
