/**
 * Launch invitations (2027-01-02, docs/PRODUCTION-RUNBOOK.md "Launch invitations"): a claim link to every pre-loaded
 * person with an email address and a DeM ID, in throttled chunks, independent of the rollout waves.
 *
 *   node scripts/launch-invites/index.ts --actor-email <sysadmin email>
 *        [--max 100] [--days 14] [--resend] [--force] [--chapter <uuid>] [--person <record id>] [--pause 5]
 *        [--apply --confirm-project <ref>]
 *
 * Without --apply it is a dry run: it reads `service_launch_preview` (counts per chapter, DeM IDs and record ids)
 * and writes nothing. With --apply it sends at most --max links, in chunks of at most 25, through the claim-send
 * function (which holds the Gmail secrets, the daily budget and the audit), then prints the preview again.
 *
 * Safe to run again: a person whose link was delivered within --days is skipped unless --force; a failed or unsent
 * link is re-sent by the next run; a link whose outcome was never recorded is listed as unknown and re-sent only with
 * --force. Ctrl-C stops after the chunk in progress. The script prints counts, DeM IDs and record ids: never a name,
 * an email address or a link.
 */
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import {
  claimSendLaunchResponseSchema,
  LAUNCH_CHUNK_MAX,
} from '../../supabase/contracts/functions.ts';
import {
  LAUNCH_CLASSES,
  launchPreviewSchema,
  type LaunchPreview,
} from '../../supabase/contracts/people.ts';
import {
  createLaunchClient,
  LaunchAbort,
  maskEmail,
  projectRef,
  readLaunchEnv,
  type LaunchClient,
} from './client.ts';

export const MAX_DEFAULT = 100;
export const MAX_LIMIT = 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface RunDeps {
  log: (line: string) => void;
  env: Record<string, string | undefined>;
  /** Replaces the Supabase and function clients (tests use an in-memory fake). */
  client?: LaunchClient;
  /** Waits between chunks (tests pass a no-op). */
  sleep?: (ms: number) => Promise<void>;
  /** True once the operator asked to stop (Ctrl-C): the run ends after the chunk in progress. */
  stopped?: () => boolean;
}

export interface RunTotals {
  sent: number;
  failed: number;
  released: number;
  chunks: number;
  remaining: number | null;
  capped: boolean;
  stopReason: 'done' | 'max' | 'capped' | 'no_progress' | 'stopped' | 'dry_run';
}

export interface RunResult {
  exitCode: number;
  totals?: RunTotals;
}

const OPTIONS = {
  'actor-email': { type: 'string' },
  max: { type: 'string' },
  days: { type: 'string' },
  resend: { type: 'boolean', default: false },
  force: { type: 'boolean', default: false },
  chapter: { type: 'string' },
  person: { type: 'string' },
  pause: { type: 'string' },
  apply: { type: 'boolean', default: false },
  'confirm-project': { type: 'string' },
} as const;

function intOption(value: unknown, name: string, fallback: number, min: number, max: number) {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new LaunchAbort(`--${name} must be a whole number from ${min} to ${max}`);
  }
  return n;
}

export interface Settings {
  actorEmail: string;
  max: number;
  days: number;
  resend: boolean;
  force: boolean;
  chapterId: string | null;
  personId: string | null;
  pauseMs: number;
  apply: boolean;
  confirmProject: string | null;
}

export function parseSettings(argv: string[]): Settings {
  const { values } = parseArgs({ args: argv, options: OPTIONS, strict: true });
  const actorEmail = (values['actor-email'] ?? '').trim();
  if (!EMAIL.test(actorEmail)) throw new LaunchAbort('Arguments are missing', ['--actor-email']);
  const chapterId = values.chapter?.trim() || null;
  if (chapterId !== null && !UUID.test(chapterId)) {
    throw new LaunchAbort('--chapter must be a chapter id (uuid)');
  }
  const personId = values.person?.trim() || null;
  if (personId !== null && !UUID.test(personId)) {
    throw new LaunchAbort('--person must be a record id (uuid)');
  }
  return {
    actorEmail,
    max: intOption(values.max, 'max', MAX_DEFAULT, 1, MAX_LIMIT),
    days: intOption(values.days, 'days', 14, 1, 365),
    resend: values.resend === true,
    force: values.force === true,
    chapterId,
    personId,
    pauseMs: intOption(values.pause, 'pause', 5, 0, 600) * 1000,
    apply: values.apply === true,
    confirmProject: values['confirm-project']?.trim() || null,
  };
}

function optionsOf(settings: Settings, limit: number): Record<string, unknown> {
  return {
    limit,
    days: settings.days,
    ...(settings.resend ? { resend: true } : {}),
    ...(settings.force ? { force: true } : {}),
    ...(settings.chapterId ? { chapterId: settings.chapterId } : {}),
    ...(settings.personId ? { personId: settings.personId } : {}),
  };
}

const LABELS: Record<(typeof LAUNCH_CLASSES)[number], string> = {
  eligible: 'to send',
  claimed: 'claimed',
  invited: 'link still valid',
  recent: 'sent recently',
  retry_later: 'failed, retried by the next run',
  in_flight: 'being sent',
  unknown: 'unknown delivery',
  address_in_use: 'address or DeM ID in use by another invitation',
  no_email: 'no email',
  no_dem_id: 'no DeM ID',
};

const list = (values: string[]) => (values.length === 0 ? '(none)' : values.join(', '));

/** Counts, DeM IDs and record ids only. */
export function printPreview(preview: LaunchPreview, log: (line: string) => void, limit: number) {
  const totals = preview.totals;
  const records = preview.perChapter.reduce((sum, chapter) => sum + chapter.records, 0);
  log(`Records: ${records}.`);
  log(
    LAUNCH_CLASSES.map((name) => `${LABELS[name]} ${totals[name] ?? 0}`).join(', ') +
      `. Minors among those to send: ${totals.minorsAmongEligible}; listed as inactive by DeMolay International: ${totals.inactiveAmongEligible}.`,
  );
  log('Per chapter:');
  for (const chapter of preview.perChapter) {
    const parts = LAUNCH_CLASSES.filter((name) => (chapter[name] ?? 0) > 0).map(
      (name) => `${LABELS[name]} ${chapter[name]}`,
    );
    log(
      `  ${chapter.name} (${chapter.chapterId}): ${chapter.records} records; ${parts.join(', ')}`,
    );
  }
  const next = preview.eligibleDemIds.slice(0, limit);
  log(
    `Next run would send ${next.length} of ${preview.eligibleDemIds.length} (DeM IDs, in order): ${list(next)}`,
  );
  log(
    `No email (record id / DeM ID): ${list(preview.withoutEmail.map((r) => `${r.recordId} / ${r.demId ?? '-'}`))}`,
  );
  log(`No DeM ID, not sent (record id): ${list(preview.withoutDemId.map((r) => r.recordId))}`);
  log(
    `Address or DeM ID held by another invitation (record id / DeM ID): ${list(preview.addressInUse.map((r) => `${r.recordId} / ${r.demId}`))}`,
  );
  log(
    `Unknown delivery, re-sent only with --person <record id> --force (record id / DeM ID): ${list(preview.unknown.map((r) => `${r.recordId} / ${r.demId}`))}`,
  );
}

async function preview(client: LaunchClient, actor: string, settings: Settings, limit: number) {
  return launchPreviewSchema.parse(
    await client.rpc('service_launch_preview', {
      p_actor: actor,
      p_options: optionsOf(settings, Math.max(limit, 1)),
    }),
  );
}

export async function run(argv: string[], deps: RunDeps): Promise<RunResult> {
  const { log } = deps;
  const settings = parseSettings(argv);
  if (settings.apply) {
    if (!settings.confirmProject) {
      throw new LaunchAbort('--apply needs every guard', ['--confirm-project']);
    }
  }
  const env = readLaunchEnv(deps.env, { send: settings.apply });
  if (settings.apply && projectRef(env.url) !== settings.confirmProject) {
    throw new LaunchAbort(
      '--confirm-project does not match the project in SUPABASE_URL: nothing was sent',
    );
  }
  const client = deps.client ?? createLaunchClient(env);
  const sleep = deps.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  const stopped = deps.stopped ?? (() => false);

  const actor = await client.resolveActor(settings.actorEmail);
  log(
    `Project ${projectRef(env.url)}, actor ${maskEmail(settings.actorEmail)} (${actor}). ` +
      `Days ${settings.days}${settings.resend ? ', resend' : ''}${settings.force ? ', FORCE' : ''}` +
      `${settings.chapterId ? `, chapter ${settings.chapterId}` : ''}` +
      `${settings.personId ? `, record ${settings.personId}` : ''}, at most ${settings.max} links.`,
  );
  const before = await preview(client, actor, settings, settings.max);
  printPreview(before, log, settings.max);
  if (!settings.apply) {
    log('Dry run: nothing was sent and nothing was written.');
    return {
      exitCode: 0,
      totals: {
        sent: 0,
        failed: 0,
        released: 0,
        chunks: 0,
        remaining: before.eligibleDemIds.length,
        capped: false,
        stopReason: 'dry_run',
      },
    };
  }

  const totals: RunTotals = {
    sent: 0,
    failed: 0,
    released: 0,
    chunks: 0,
    remaining: null,
    capped: false,
    stopReason: 'done',
  };
  let idle = 0;
  while (true) {
    if (stopped()) {
      totals.stopReason = 'stopped';
      break;
    }
    const attempted = totals.sent + totals.failed;
    if (attempted >= settings.max) {
      totals.stopReason = 'max';
      break;
    }
    const limit = Math.min(LAUNCH_CHUNK_MAX, settings.max - attempted);
    const answer = claimSendLaunchResponseSchema.parse(
      await client.claimSend({
        launch: true,
        requestId: randomUUID(),
        actorId: actor,
        ...optionsOf(settings, limit),
      }),
    );
    totals.chunks += 1;
    totals.sent += answer.sent;
    totals.failed += answer.failed;
    totals.released += answer.released;
    totals.remaining = answer.remaining;
    log(
      `Chunk ${totals.chunks}: sent ${answer.sent}, failed ${answer.failed}, not sent ${answer.released}, ` +
        `remaining ${answer.remaining}${answer.capped ? ', stopped by the daily budget or the sender' : ''}.`,
    );
    if (answer.capped) {
      totals.capped = true;
      totals.stopReason = 'capped';
      break;
    }
    if (answer.remaining === 0) {
      totals.stopReason = 'done';
      break;
    }
    // Three chunks in a row that deliver nothing end the run.
    idle = answer.sent === 0 ? idle + 1 : 0;
    if (idle >= 3) {
      totals.stopReason = 'no_progress';
      break;
    }
    if (settings.pauseMs > 0) await sleep(settings.pauseMs);
  }

  log(
    `Sent ${totals.sent}, failed ${totals.failed}, not sent ${totals.released} in ${totals.chunks} chunks. ` +
      `Stopped: ${totals.stopReason}.`,
  );
  if (totals.stopReason === 'capped') {
    log(
      'The daily budget or the sender stopped the run. Run the same command again tomorrow, or after fixing the sender.',
    );
  } else if (totals.stopReason === 'no_progress') {
    log(
      'Nothing was delivered in three chunks. Check the Gmail account and the claim-send logs before running again.',
    );
  }
  log('After the run:');
  printPreview(await preview(client, actor, settings, LAUNCH_CHUNK_MAX), log, LAUNCH_CHUNK_MAX);
  return { exitCode: totals.stopReason === 'no_progress' ? 1 : 0, totals };
}

export async function main(argv: string[]): Promise<number> {
  let stop = false;
  const onSigint = () => {
    if (stop) process.exit(130);
    stop = true;
    console.log('Stopping after the chunk in progress (Ctrl-C again to quit at once).');
  };
  process.on('SIGINT', onSigint);
  try {
    const result = await run(argv, {
      log: (line) => console.log(line),
      env: process.env,
      stopped: () => stop,
    });
    return result.exitCode;
  } catch (error) {
    if (error instanceof LaunchAbort) {
      console.error(
        `${error.message}${error.details.length > 0 ? `: ${error.details.join(', ')}` : ''}`,
      );
      return 2;
    }
    console.error('Unexpected failure: nothing more was sent');
    return 1;
  } finally {
    process.off('SIGINT', onSigint);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2));
}
