import { describe, expect, it } from 'vitest';

import { contentSecurityPolicy } from './csp';

const directive = (policy: string, name: string) =>
  policy.split('; ').find((part) => part.startsWith(`${name} `));

describe('content security policy', () => {
  it('never allows inline scripts or eval outside development', () => {
    const scripts = directive(contentSecurityPolicy({ nonce: 'abc' }), 'script-src');
    expect(scripts).toContain("'nonce-abc'");
    expect(scripts).not.toMatch(/unsafe/);
  });

  it('allows Turnstile only where it is asked for', () => {
    expect(contentSecurityPolicy({ nonce: 'abc' })).not.toContain('cloudflare');
    const join = contentSecurityPolicy({
      nonce: 'abc',
      turnstile: true,
      connect: ['https://f.example'],
    });
    expect(directive(join, 'frame-src')).toBe('frame-src https://challenges.cloudflare.com');
    expect(directive(join, 'connect-src')).toContain('https://f.example');
  });
});
