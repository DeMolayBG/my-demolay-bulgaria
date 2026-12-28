import { z } from 'zod';

import { REPORT_OUTCOMES, type ReportStatus } from '@/domain';
import { optionalText } from '@/domain/schemas';

/**
 * URL state of the reports queue (M2h.7): `/admin/reports?status=open|closed|all&report=<id>`.
 * `open` is the default and stays out of the URL; the drawer id keeps Back working.
 */
export type ReportsFilter = ReportStatus | 'all';

export interface ReportsUrlState {
  status: ReportsFilter;
  report: string | null;
}

export const OUTCOME_NOTE_MAX = 500;

export function parseReportsQuery(params: URLSearchParams): ReportsUrlState {
  const status = params.get('status');
  const report = params.get('report')?.trim();
  return {
    status: status === 'closed' || status === 'all' ? status : 'open',
    report: report ? report : null,
  };
}

export function serializeReportsQuery(state: ReportsUrlState): URLSearchParams {
  const params = new URLSearchParams();
  if (state.status !== 'open') params.set('status', state.status);
  if (state.report) params.set('report', state.report);
  return params;
}

export const closeReportSchema = z.object({
  outcome: z.enum(REPORT_OUTCOMES, { error: 'validation.selectOption' }),
  note: optionalText(OUTCOME_NOTE_MAX),
});
export type CloseReportValues = z.input<typeof closeReportSchema>;
export type CloseReportOutput = z.output<typeof closeReportSchema>;
