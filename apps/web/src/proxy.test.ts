// @vitest-environment node
import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';

import { proxy } from './proxy';

const ask = (path: string) => proxy(new NextRequest(`http://localhost:3000${path}`));

describe('proxy', () => {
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

  it('answers 404 for an unknown address, with the policy', () => {
    const response = ask('/en/nothing');
    expect(response.status).toBe(404);
    expect(response.headers.get('x-middleware-rewrite')).toBe('http://localhost:3000/en/missing');
    expect(response.headers.get('content-security-policy')).toContain('nonce-');
  });
});
