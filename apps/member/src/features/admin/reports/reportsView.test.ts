import { describe, expect, it } from 'vitest';

import { closeReportSchema, parseReportsQuery, serializeReportsQuery } from './reportsView';

describe('reports query', () => {
  it('defaults to open and round-trips', () => {
    expect(parseReportsQuery(new URLSearchParams())).toEqual({ status: 'open', report: null });
    const state = parseReportsQuery(new URLSearchParams('status=closed&report=rep-1'));
    expect(state).toEqual({ status: 'closed', report: 'rep-1' });
    expect(serializeReportsQuery(state).toString()).toBe('status=closed&report=rep-1');
    expect(serializeReportsQuery({ status: 'open', report: null }).toString()).toBe('');
    expect(parseReportsQuery(new URLSearchParams('status=bogus')).status).toBe('open');
  });

  it('needs an outcome and caps the note', () => {
    expect(closeReportSchema.safeParse({ outcome: 'warned', note: '' }).success).toBe(true);
    expect(closeReportSchema.safeParse({ outcome: '', note: '' }).success).toBe(false);
    expect(closeReportSchema.safeParse({ outcome: 'warned', note: 'x'.repeat(501) }).success).toBe(
      false,
    );
  });
});
