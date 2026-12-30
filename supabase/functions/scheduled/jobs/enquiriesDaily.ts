/**
 * The daily work on enquiries from the website (M5): `service_enquiries_daily` deletes what is past
 * 12 months and sends one reminder for each enquiry still new after 7 days. A second run of the day
 * does nothing. The summary holds counts only.
 */
import { z } from 'zod';

import { callRpc } from '../../_shared/core/signupCounters.ts';
import type { Job } from './types.ts';

const count = z.number().int().nonnegative();
/** Strict: an unexpected key fails the job instead of reaching `job_runs`. */
export const enquiriesRunSchema = z.strictObject({ purged: count, reminded: count });

export const enquiriesDaily: Job = async ({ database, log }) => {
  try {
    const run = enquiriesRunSchema.parse(await callRpc(database, 'service_enquiries_daily', {}));
    return { ok: true, summary: { purged: run.purged, reminded: run.reminded } };
  } catch (error) {
    // No message: a database error may quote a value.
    log.error('enquiries_daily_failed', {
      error: error instanceof Error ? error.name : 'unknown',
    });
    return { ok: false, summary: { failed: 1 } };
  }
};
