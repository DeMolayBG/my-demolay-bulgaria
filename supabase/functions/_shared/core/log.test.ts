import { describe, expect, it } from 'vitest';

import { addressTag, createLogger, redact, requestId } from './log.ts';

describe('logger', () => {
  it('leaves no address, phone, code, token or password behind', () => {
    const lines: string[] = [];
    const log = createLogger({ fn: 'x' }, (line) => lines.push(line));
    log.error('failed for someone@example.org', {
      email: 'someone@example.org',
      phone: '+359000000900',
      body: { emailCode: '123456', password: 'hunter2', nested: [{ apikey: 'k-secret' }] },
      headers: { authorization: 'Bearer abc.def', 'x-dm-sink-token': 't-secret' },
      query: 'to=someone@example.org&c=654321&n=359000000901',
      cause: new Error('hunter3'),
      status: 500,
    });
    const all = lines.join('\n');
    for (const secret of [
      'someone@',
      '359000000900',
      '359000000901',
      '123456',
      '654321',
      'hunter',
      'k-secret',
      'abc.def',
      't-secret',
    ]) {
      expect(all).not.toContain(secret);
    }
    expect(JSON.parse(all)).toMatchObject({ level: 'error', fn: 'x', status: 500 });
  });

  it('keeps ids and stops at deep nesting', () => {
    const id = requestId();
    expect(redact({ requestId: id })).toEqual({ requestId: id });
    expect(JSON.stringify(redact({ a: { b: { c: { d: { e: { f: { g: 1 } } } } } } }))).toContain(
      'truncated',
    );
  });

  it('tags an address with a keyed hash', async () => {
    const tag = await addressTag('pepper-1', ' Someone@Example.org ');
    expect(tag).toMatch(/^[0-9a-f]{8}$/);
    expect(await addressTag('pepper-1', 'someone@example.org')).toBe(tag);
    expect(await addressTag('pepper-2', 'someone@example.org')).not.toBe(tag);
  });

  it('leaves no IP address, city or user agent behind (M2g.7)', () => {
    const lines: string[] = [];
    const log = createLogger({ fn: 'usage-session' }, (line) => lines.push(line));
    log.warn('geo failed for 192.0.2.44 and 2001:db8::5:6:7', {
      ip: '198.51.100.9',
      city: 'Testgrad',
      userAgent: 'Mozilla/5.0 (Fictional)',
      at: '2026-12-28T10:37:14.995Z',
    });
    const line = lines.join('\n');
    for (const leak of ['192.0.2.44', '2001:db8', '198.51.100.9', 'Testgrad', 'Fictional']) {
      expect(line).not.toContain(leak);
    }
    // A time of day is not mistaken for an address.
    expect(line).toContain('10:37:14');
  });
});
