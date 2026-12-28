/**
 * One run of the push outbox (M2j.5): claim the due rows, send each title and link to its device,
 * and report every outcome so SQL retries, deletes a gone device or gives up. The payload is the
 * title in the reader's language and the link path, nothing else (the payload rule).
 */
import type { PushSendResponse } from '../../contracts/functions.ts';
import type { PushClaimRow } from '../../contracts/engagement.ts';
import type { Logger } from '../_shared/core/log.ts';
import { sendPush, type PushOutcome, type VapidKeys } from '../_shared/core/webPush.ts';
import pushBg from '../_shared/templates/push.bg.json' with { type: 'json' };
import pushEn from '../_shared/templates/push.en.json' with { type: 'json' };

/** A run stops claiming after this long, so the next minute's run does not overlap it. */
export const TIME_BUDGET_MS = 45_000;

const TITLES: Record<'bg' | 'en', Record<string, string>> = { bg: pushBg, en: pushEn };

export interface PushWorkerDeps {
  claim(limit: number): Promise<PushClaimRow[]>;
  complete(id: string, outcome: PushOutcome, error?: string): Promise<void>;
  fetch: typeof fetch;
  clock: () => number;
  log: Pick<Logger, 'info' | 'warn' | 'error'>;
}

/** The link path the app opens (SQL stores only app paths); anything else becomes the home page. */
export function linkPath(link: string | null): string {
  return link && link.startsWith('/') && !link.startsWith('//') ? link : '/';
}

export async function runPush(
  deps: PushWorkerDeps,
  keys: VapidKeys,
  limit: number,
): Promise<PushSendResponse> {
  const started = deps.clock();
  const result: PushSendResponse = { claimed: 0, sent: 0, gone: 0, retried: 0, failed: 0 };
  const rows = await deps.claim(limit);
  result.claimed = rows.length;
  for (const row of rows) {
    if (deps.clock() - started > TIME_BUDGET_MS) {
      // The lease runs out and a later run takes the rest.
      break;
    }
    const title = TITLES[row.language]?.[row.title_key];
    if (!title) {
      await deps.complete(row.id, 'permanent', 'unknown_title');
      result.failed += 1;
      continue;
    }
    const { outcome, status } = await sendPush(
      { endpoint: row.endpoint, p256dh: row.p256dh, auth: row.auth },
      { title, link: linkPath(row.link) },
      keys,
      { fetch: deps.fetch, nowSeconds: Math.floor(deps.clock() / 1000) },
    );
    await deps.complete(
      row.id,
      outcome,
      outcome === 'sent' ? undefined : `status_${status ?? 'network'}`,
    );
    if (outcome === 'sent') result.sent += 1;
    else if (outcome === 'gone') result.gone += 1;
    else if (outcome === 'transient') result.retried += 1;
    else result.failed += 1;
  }
  return result;
}
