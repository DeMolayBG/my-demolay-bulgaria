import { describe, expect, it } from 'vitest';

import { campaignConsentAllowed, type CampaignRow } from '@/domain/types/donations';

import { CAMPAIGN_CSV_COLUMNS, campaignCsv } from './campaignCsv';

const row: CampaignRow = {
  userId: 'u-1',
  name: { en: '=Fictional Donor', bg: 'Измислен Дарител' },
  email: 'donor@example.org',
  chapterId: 'ch-1',
  chapterName: { en: 'Test Chapter', bg: 'Тестова обител' },
  memberType: 'parent',
  firstOn: '2026-01-05',
  lastOn: '2026-11-05',
  totalCents: 12_550,
  count: 3,
  monthlyActive: true,
  consentAt: '2026-12-20T10:00:00.000Z',
  consentVersion: '2026-12',
};

describe('campaign CSV', () => {
  it('writes translated headers, the reader’s language, euros and plain dates; formulas are neutralised', () => {
    const csv = campaignCsv(
      [row],
      'en',
      (key) => key.toUpperCase(),
      (yes) => (yes ? 'Y' : 'N'),
    );
    const [header, line] = csv.split(/\r?\n/);
    expect(header).toBe(CAMPAIGN_CSV_COLUMNS.map((c) => c.toUpperCase()).join(','));
    expect(line).toContain('donor@example.org');
    expect(line).toContain('125.50');
    expect(line).toContain('2026-12-20');
    expect(line).not.toMatch(/^=/);
    expect(
      campaignCsv(
        [row],
        'bg',
        (k) => k,
        () => '',
      ),
    ).toContain('Измислен Дарител');
  });
});

describe('who may give the fundraising consent', () => {
  it('adults and parents, never a minor', () => {
    expect(campaignConsentAllowed('parent', false)).toBe(true);
    expect(campaignConsentAllowed('advisor', true)).toBe(true);
    expect(campaignConsentAllowed('active', false)).toBe(false);
  });
});
