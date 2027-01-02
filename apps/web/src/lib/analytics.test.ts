import { afterEach, describe, expect, it, vi } from 'vitest';

import { isAnalyticsAddress } from './analytics';
import { unknownAddress } from './unknownAddress';

const SETTING = 'NEXT_PUBLIC_VERCEL_OBSERVABILITY_CLIENT_CONFIG';

describe('the addresses of the visitor statistics and the speed measurements', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('lets the fixed ones through, and nothing beside them', () => {
    expect(unknownAddress('/_vercel/insights/script.js')).toBeNull();
    expect(unknownAddress('/_vercel/insights/view')).toBeNull();
    expect(unknownAddress('/_vercel/speed-insights/script.js')).toBeNull();
    expect(unknownAddress('/_vercel/speed-insights/vitals')).toBeNull();
    expect(unknownAddress('/_vercel/other')).toBe('bg');
    expect(unknownAddress('/a1b2c3/script.js')).toBe('bg');
  });

  it('lets through exactly the ones Vercel made up for this build', () => {
    vi.stubEnv(
      SETTING,
      JSON.stringify({
        analytics: { scriptSrc: '/a1b2c3/script.js', viewEndpoint: '/a1b2c3/view' },
        speedInsights: { scriptSrc: '/d4e5f6/script.js', endpoint: 'd4e5f6/vitals', sampleRate: 1 },
      }),
    );
    expect(unknownAddress('/a1b2c3/script.js')).toBeNull();
    expect(unknownAddress('/a1b2c3/view')).toBeNull();
    expect(unknownAddress('/a1b2c3/other')).toBe('bg');
    expect(unknownAddress('/d4e5f6/script.js')).toBeNull();
    expect(unknownAddress('/d4e5f6/vitals')).toBeNull();
    expect(unknownAddress('/d4e5f6/other')).toBe('bg');
  });

  it.each(['not json', 'null', '{}'])('ignores the setting %s', (value) => {
    vi.stubEnv(SETTING, value);
    expect(isAnalyticsAddress('/a1b2c3/script.js')).toBe(false);
  });
});
