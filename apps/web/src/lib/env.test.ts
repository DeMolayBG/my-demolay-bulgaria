import { describe, expect, it } from 'vitest';

import { parseWebEnv } from './env';

const jwt = (role: string) =>
  `x.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.signature`;

describe('website settings', () => {
  it('starts with nothing set: not indexed, no member link', () => {
    const env = parseWebEnv({});
    expect(env.SITE_INDEXABLE).toBe(false);
    expect(env.NEXT_PUBLIC_MEMBER_URL).toBeUndefined();
    expect(parseWebEnv({ NEXT_PUBLIC_MEMBER_URL: '' }).NEXT_PUBLIC_MEMBER_URL).toBeUndefined();
  });

  it('drops a trailing slash', () => {
    expect(parseWebEnv({ NEXT_PUBLIC_SITE_URL: 'https://a.example/' }).NEXT_PUBLIC_SITE_URL).toBe(
      'https://a.example',
    );
  });

  it('refuses fixtures in production', () => {
    expect(() => parseWebEnv({ WEB_ENV: 'production', WEB_DATA: 'fixtures' })).toThrow(/WEB_DATA/);
  });

  it.each(['sb_secret_abc', jwt('service_role')])(
    'refuses a secret key without repeating it',
    (key) => {
      let message = '';
      try {
        parseWebEnv({ SUPABASE_PUBLISHABLE_KEY: key });
      } catch (error) {
        message = (error as Error).message;
      }
      expect(message).toMatch(/SUPABASE_PUBLISHABLE_KEY/);
      expect(message).not.toContain(key);
    },
  );

  it('accepts the publishable key in both forms', () => {
    for (const key of ['sb_publishable_abc', jwt('anon')])
      expect(parseWebEnv({ SUPABASE_PUBLISHABLE_KEY: key }).SUPABASE_PUBLISHABLE_KEY).toBe(key);
  });
});
