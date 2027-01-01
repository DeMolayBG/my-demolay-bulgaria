// @vitest-environment node
import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { proxy } from './proxy';

const ask = (path: string) => proxy(new NextRequest(`http://localhost:3000${path}`));

describe('proxy', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('sends / to Bulgarian', () => {
    expect(ask('/').headers.get('location')).toBe('http://localhost:3000/bg');
  });

  it('gives a page a policy with a fresh nonce', () => {
    const [first, second] = [ask('/bg'), ask('/bg')].map((r) =>
      r.headers.get('content-security-policy'),
    );
    expect(first).toMatch(/script-src 'self' 'nonce-/);
    expect(first).not.toContain('cloudflare');
    expect(first).not.toBe(second);
  });

  it.each(['/bg/join', '/en/join?chapter=demo-sofia'])(
    'allows Turnstile and the enquiry function on %s',
    (path) => {
      vi.stubEnv('NEXT_PUBLIC_ENQUIRY_URL', 'https://db.example/functions/v1/enquiry-submit');
      const policy = ask(path).headers.get('content-security-policy');
      expect(policy).toContain(
        "connect-src 'self' https://challenges.cloudflare.com https://db.example/functions/v1/enquiry-submit",
      );
      expect(policy).toContain('frame-src https://challenges.cloudflare.com');
    },
  );

  it.each(['/bg', '/en/privacy', '/bg/join/more', '/bg/news/join'])(
    'allows neither on %s',
    (path) => {
      vi.stubEnv('NEXT_PUBLIC_ENQUIRY_URL', 'https://db.example/functions/v1/enquiry-submit');
      const policy = ask(path).headers.get('content-security-policy');
      expect(policy).not.toContain('cloudflare');
      expect(policy).not.toContain('db.example');
    },
  );

  it('answers 404 for an unknown address, with the policy', () => {
    const response = ask('/en/nothing');
    expect(response.status).toBe(404);
    expect(response.headers.get('x-middleware-rewrite')).toBe('http://localhost:3000/en/missing');
    expect(response.headers.get('content-security-policy')).toContain('nonce-');
  });
});
