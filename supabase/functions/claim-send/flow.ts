/**
 * `POST claim-send` (a signed-in system administrator, M2d.9). Opens a rollout wave, reminds its
 * invited people, or sends one person's link now. The caller's JWT is verified and must hold
 * `system.manage`; the service key then asks `service_wave_claim_batch` for the links (a raw token
 * exists only in that answer) and mails each one to the address on its own invitation. The answer
 * holds counts only. Nothing that identifies a person (an address, a name, a link, a token) is
 * ever logged or answered.
 *
 * Launch invitations (2027-01-02): a body with `launch: true` sends one chunk of claim links from
 * `service_launch_claim_batch`, independent of the waves. The operator's script (scripts/launch-invites)
 * calls it with `x-dm-cron-key` (`CRON_SECRET`, never the scheduler key) and an `actorId` that SQL
 * re-checks for `system.manage`; a signed-in system administrator may call it too. Each outcome is
 * reported with `service_claim_delivery`, so a failed or unsent link is re-sent by the next run.
 * Bulk mail never uses the system reserve nor the sign-up slice of the day: a claimant still gets
 * their sign-in code.
 */
import {
  claimSendRequestSchema,
  type ClaimSendLaunchRequest,
  type ClaimSendLaunchResponse,
  type ClaimSendResponse,
  type ClaimSendWaveRequest,
} from '../../contracts/functions.ts';
import { claimBatchSchema, launchBatchSchema } from '../../contracts/people.ts';
import type { ServiceInvitation } from '../../contracts/services.ts';
import type { Config } from '../_shared/core/config.ts';
import { EdgeError, type PostgrestLike } from '../_shared/core/errors.ts';
import { sha256Hex } from '../_shared/core/hmac.ts';
import { pickLocalized, type Language } from '../_shared/core/locale.ts';
import type { Providers } from '../_shared/core/providers/factory.ts';
import { wrapEmail, type EmailBlock } from '../_shared/core/render.ts';
import { callRpc, takeCounter, type RpcClient } from '../_shared/core/signupCounters.ts';
import { renderSystem } from '../_shared/core/templates.ts';
import { hasCronKey, requireUser, type ClaimsVerifier } from '../_shared/deno/clients.ts';
import { allowedOrigins, loadConfig, type Env } from '../_shared/deno/env.ts';
import { handle } from '../_shared/deno/serve.ts';

/** Calls per hour and administrator: opening, reminding and "Send link now" together. */
export const CALLS_PER_HOUR = 30;
/** Launch chunks per hour and actor (25 links each). */
export const LAUNCH_CALLS_PER_HOUR = 60;
/** `service_wave_claim_batch` gives a claim link 30 days (`CLAIM_TTL_DAYS`). */
export const VALID_DAYS = 30;

/** The service client: RPCs, and the one table read that finds a person's wave. */
export interface ServiceDb extends RpcClient {
  from(table: string): {
    select(columns: string): {
      in(
        column: string,
        values: string[],
      ): PromiseLike<{ data: unknown; error: PostgrestLike | null }>;
    };
  };
}

export interface ClaimSendDeps {
  service: () => ServiceDb;
  /** Acts as the caller, so SQL says what the caller may do. */
  user: (req: Request) => RpcClient;
  verify: ClaimsVerifier;
  providers: (config: Config) => Providers;
  now?: () => number;
  write?: (line: string) => void;
}

type Invitation = NonNullable<ServiceInvitation>;

/** Bulgarian first, English under it: an invitee has no member row and so no language yet. */
export function renderClaim(invitation: Invitation, link: string) {
  const block = (language: Language) => {
    const template = renderSystem('invitation', language, {
      inviter: pickLocalized(invitation.inviterName, language),
      chapter: pickLocalized(invitation.chapterName, language),
      days: VALID_DAYS,
    });
    const content: EmailBlock = {
      lang: language,
      paragraphs: [template.intro, template.expires, template.ignore],
      button: { label: template.button, url: link },
      footer: [template.footer],
    };
    return { template, content };
  };
  const bg = block('bg');
  return wrapEmail({
    ...bg.content,
    subject: bg.template.subject,
    preheader: bg.template.preheader,
    alternate: block('en').content,
  });
}

/** The one wave of the named people (the "Send link now" action has none in its body). */
async function waveOf(service: ServiceDb, personIds: string[]): Promise<number> {
  const { data, error } = await service
    .from('person_records')
    .select('rollout_wave')
    .in('id', personIds);
  if (error) throw new EdgeError('edgeErrors.errors.serverError', 500);
  const waves = new Set(
    ((data ?? []) as Array<{ rollout_wave: number | null }>).map((row) => row.rollout_wave),
  );
  const [wave] = [...waves];
  if (waves.size !== 1 || typeof wave !== 'number') {
    // Unknown people, people with no wave, or people of different waves.
    throw new EdgeError('edgeErrors.errors.notFound', 404);
  }
  return wave;
}

type BatchItem = { invitationId: string; token: string; personId: string };

/**
 * The launch slice of the day: what is left of EMAIL_DAILY_MAX after the system reserve and the
 * sign-up slice, so the people invited can still receive their sign-in codes.
 */
export function launchDailyMax(config: Config): number {
  const open = config.EMAIL_DAILY_MAX - config.EMAIL_SYSTEM_RESERVE;
  return Math.max(open - Math.min(config.EMAIL_SIGNUP_DAILY_MAX, open), 0);
}

interface Run {
  config: Config;
  pepper: string;
  service: ServiceDb;
  providers: Providers;
  log: { warn: (event: string, fields?: Record<string, unknown>) => void };
  now: () => number;
}

type Outcome = 'sent' | 'failed' | 'released';

/**
 * Mails the links in order. The first refusal of the budget or of the sending side stops the rest,
 * which are released unmailed. `lanes` are the daily counters taken before each mail.
 */
async function mailAll(
  run: Run,
  items: BatchItem[],
  lanes: ReadonlyArray<{ kind: string; max: number }>,
): Promise<{ outcomes: Outcome[]; capped: boolean }> {
  const outcomes: Outcome[] = [];
  let capped = false;
  for (const item of items) {
    if (capped) {
      outcomes.push('released');
      continue;
    }
    let outcome: Outcome = 'failed';
    try {
      for (const lane of lanes) {
        await takeCounter(
          run.service,
          run.pepper,
          { kind: lane.kind, subject: 'all', max: lane.max, unit: 'day' },
          run.now,
        );
      }
      const invitation = (await callRpc(run.service, 'service_invitation_get', {
        p_id: item.invitationId,
        p_token: item.token,
      })) as ServiceInvitation;
      if (invitation?.tokenOk && invitation.status === 'pending') {
        const link = `${run.config.appBaseUrl}/invite/${encodeURIComponent(item.token)}`;
        const answer = await run.providers.email.send({
          to: invitation.email,
          ...renderClaim(invitation, link),
          idempotencyKey: `claim:${item.invitationId}:${(await sha256Hex(item.token)).slice(0, 8)}`,
        });
        if (answer.ok) outcome = 'sent';
        else {
          run.log.warn('email_failed', { reason: answer.error.code });
          // The sending side is down or out of quota: the rest would fail the same way.
          if (answer.error.senderFault || answer.error.retryAfterSeconds !== undefined) {
            capped = true;
          }
        }
      }
    } catch (error) {
      if (error instanceof EdgeError && error.status === 429) {
        capped = true;
        outcome = 'released';
      }
      run.log.warn('email_failed', { reason: error instanceof EdgeError ? error.key : 'unknown' });
    }
    outcomes.push(outcome);
  }
  return { outcomes, capped };
}

/** Records each outcome; a report that fails leaves the links pending, listed as unknown later. */
async function report(run: Run, items: BatchItem[], outcomes: Outcome[]): Promise<void> {
  if (items.length === 0) return;
  try {
    await callRpc(run.service, 'service_claim_delivery', {
      p_items: items.map((item, index) => ({
        personId: item.personId,
        invitationId: item.invitationId,
        outcome: outcomes[index] === 'sent' ? 'sent' : 'failed',
      })),
    });
  } catch {
    run.log.warn('delivery_report_failed', { count: items.length });
  }
}

const count = (outcomes: Outcome[], wanted: Outcome) =>
  outcomes.filter((outcome) => outcome === wanted).length;

export function claimSendHandler(env: Env, deps: ClaimSendDeps) {
  const now = deps.now ?? Date.now;
  return handle(
    {
      name: 'claim-send',
      methods: ['POST'],
      origins: allowedOrigins(env),
      schema: claimSendRequestSchema,
      ...(deps.write && { write: deps.write }),
    },
    async ({ req, body, log }): Promise<ClaimSendResponse | ClaimSendLaunchResponse> => {
      const operator = req.headers.has('x-dm-cron-key');
      const caller = operator ? null : await requireUser(req, deps.verify);
      let config: Config;
      let pepper: string;
      let service: ServiceDb;
      let providers: Providers;
      try {
        config = loadConfig(env);
        if (!config.CODE_HMAC_PEPPER) throw new Error('CODE_HMAC_PEPPER');
        pepper = config.CODE_HMAC_PEPPER;
      } catch {
        log.error('configuration_invalid');
        throw new EdgeError('edgeErrors.errors.notConfigured', 503);
      }
      // The operator's key is CRON_SECRET only: the scheduler key of the cron jobs never sends links.
      if (operator && !hasCronKey(req, config)) {
        throw new EdgeError('edgeErrors.errors.unauthorized', 401);
      }
      try {
        service = deps.service();
        providers = deps.providers(config);
      } catch {
        log.error('configuration_invalid');
        throw new EdgeError('edgeErrors.errors.notConfigured', 503);
      }
      const run: Run = { config, pepper, service, providers, log, now };
      const take = (kind: string, subject: string, max: number) =>
        takeCounter(service, pepper, { kind, subject, max, unit: 'hour' }, now);
      // Bulk links never use the system reserve (recovery, staff invitations, alerts).
      const open = config.EMAIL_DAILY_MAX - config.EMAIL_SYSTEM_RESERVE;

      if ('launch' in body) {
        const request: ClaimSendLaunchRequest = body;
        // The operator names the actor; a signed-in caller is the actor and names nobody.
        if (operator !== (request.actorId !== undefined)) {
          throw new EdgeError('edgeErrors.errors.invalidRequest', 422);
        }
        const actor = caller?.userId ?? request.actorId!;
        if (caller) {
          const allowed = await callRpc(deps.user(req), 'can_i', { p: 'system.manage' });
          if (allowed !== true) throw new EdgeError('edgeErrors.errors.forbidden', 403);
        }
        await take('fn_launch', actor, LAUNCH_CALLS_PER_HOUR);
        const options: Record<string, unknown> = {
          limit: request.limit,
          ...(request.days !== undefined ? { days: request.days } : {}),
          ...(request.resend ? { resend: true } : {}),
          ...(request.force ? { force: true } : {}),
          ...(request.chapterId ? { chapterId: request.chapterId } : {}),
          ...(request.personId ? { personId: request.personId } : {}),
        };
        // SQL re-checks the actor (system.manage, active) and replays a repeated request id.
        const batch = launchBatchSchema.parse(
          await callRpc(service, 'service_launch_claim_batch', {
            p_actor: actor,
            p_options: options,
            p_request_id: request.requestId,
          }),
        );
        const { outcomes, capped } = await mailAll(run, batch.items, [
          { kind: 'email_day_launch', max: launchDailyMax(config) },
          { kind: 'email_day_total', max: open },
        ]);
        await report(run, batch.items, outcomes);
        const released = count(outcomes, 'released');
        const answer: ClaimSendLaunchResponse = {
          launch: true,
          sent: count(outcomes, 'sent'),
          failed: count(outcomes, 'failed'),
          released,
          remaining: batch.remaining,
          capped,
          delivery: 'email',
        };
        log.info('launch_batch', {
          operator,
          created: batch.items.length,
          sent: answer.sent,
          failed: answer.failed,
          released,
          remaining: answer.remaining,
          capped,
        });
        return answer;
      }

      // Waves and "Send link now" are for a signed-in administrator only.
      if (!caller) throw new EdgeError('edgeErrors.errors.forbidden', 403);
      const userId = caller.userId;
      // Who may do this is decided before anything is counted or created.
      const allowed = await callRpc(deps.user(req), 'can_i', { p: 'system.manage' });
      if (allowed !== true) throw new EdgeError('edgeErrors.errors.forbidden', 403);
      await take('fn_user', userId, CALLS_PER_HOUR);

      const request: ClaimSendWaveRequest = body;
      const wave = request.wave ?? (await waveOf(service, request.personIds ?? []));
      const filter: Record<string, unknown> = {
        ...(request.reminder ? { reminder: true } : {}),
        ...(request.chapterId ? { chapterId: request.chapterId } : {}),
        ...(request.personIds ? { personIds: request.personIds } : {}),
      };
      // The audit request id makes a repeat of the same call a replay: SQL answers no links.
      const batch = claimBatchSchema.parse(
        await callRpc(service, 'service_wave_claim_batch', {
          p_wave: wave,
          p_actor: userId,
          p_filter: filter,
          p_request_id: request.requestId,
        }),
      );

      // A link that cannot be mailed is counted, never thrown: the others still go out, and the
      // launch run (or a reminder) renews the link of the one that failed.
      const { outcomes } = await mailAll(run, batch, [{ kind: 'email_day_total', max: open }]);
      await report(run, batch, outcomes);
      const sent = count(outcomes, 'sent');
      const failed = batch.length - sent;

      const skipped = request.personIds ? Math.max(request.personIds.length - batch.length, 0) : 0;
      log.info('claim_batch', {
        wave,
        reminder: request.reminder === true,
        created: batch.length,
        sent,
        failed,
        skipped,
      });
      return { wave, sent, failed, skipped, delivery: 'email' };
    },
  );
}
