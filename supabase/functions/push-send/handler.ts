/**
 * `POST push-send` (M2j.5), called by the scheduler every minute and after an important post. Only
 * the cron or the scheduler key gets as far as the database; without the VAPID keys it answers 503.
 */
import { pushSendRequestSchema, type PushSendResponse } from '../../contracts/functions.ts';
import type { PushClaimRow } from '../../contracts/engagement.ts';
import type { Config } from '../_shared/core/config.ts';
import { EdgeError } from '../_shared/core/errors.ts';
import { requireCronKey } from '../_shared/deno/clients.ts';
import { allowedOrigins, loadConfig, type Env } from '../_shared/deno/env.ts';
import { handle } from '../_shared/deno/serve.ts';
import { runPush } from './worker.ts';

/** The part of the service client this function uses. */
export interface Database {
  rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
}

export function pushSendHandler(
  env: Env,
  connect: (config: Config) => Database,
  deps: { fetch: typeof fetch; clock?: () => number; write?: (line: string) => void },
) {
  const clock = deps.clock ?? Date.now;
  return handle(
    {
      name: 'push-send',
      methods: ['POST'],
      origins: allowedOrigins(env),
      ...(deps.write && { write: deps.write }),
    },
    async ({ req, requestId, rawBody, log }) => {
      const notConfigured = new EdgeError('edgeErrors.errors.notConfigured', 503);
      let config: Config;
      try {
        config = loadConfig(env);
      } catch {
        throw notConfigured;
      }
      requireCronKey(req, config, { allowScheduler: true });

      let json: unknown;
      try {
        json = rawBody.trim() === '' ? {} : JSON.parse(rawBody);
      } catch {
        json = undefined;
      }
      const request = pushSendRequestSchema.safeParse(json);
      if (!request.success) throw new EdgeError('edgeErrors.errors.invalidRequest', 422);

      const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = config;
      if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY || !VAPID_SUBJECT) throw notConfigured;
      let database: Database;
      try {
        database = connect(config);
      } catch {
        log.error('configuration_invalid');
        throw notConfigured;
      }
      async function call<T>(name: string, args: Record<string, unknown>): Promise<T> {
        const { data, error } = await database.rpc(name, args);
        // `handle` maps a PostgREST error to the envelope without its text.
        if (error) throw error;
        return data as T;
      }
      const result: PushSendResponse = await runPush(
        {
          claim: (limit) =>
            call<PushClaimRow[]>('push_claim', { p_limit: limit, p_worker: requestId }),
          complete: async (id, outcome, error) => {
            await call('push_complete', {
              p_id: id,
              p_outcome: outcome,
              ...(error && { p_error: error }),
            });
          },
          fetch: deps.fetch,
          clock,
          log,
        },
        { publicKey: VAPID_PUBLIC_KEY, privateKey: VAPID_PRIVATE_KEY, subject: VAPID_SUBJECT },
        request.data.limit ?? config.PUSH_BATCH,
      );
      log.info('push_run', result);
      return result;
    },
  );
}
