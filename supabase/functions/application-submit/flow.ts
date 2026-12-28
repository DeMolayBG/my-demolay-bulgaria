/**
 * `POST application-submit` (anonymous): the public membership application (M2h.11). SQL decides
 * and validates everything (`service_application_submit`); this function only keeps robots out:
 *
 * - `token` answers a signed start time; `submit` refuses a form sent sooner than 20 seconds after
 *   it, or more than 6 hours after it, with the same `formExpired` answer;
 * - the honeypot field (`website`) must be empty; a filled one gets that same answer;
 * - Turnstile when the project has it on, and a per-IP call counter;
 * - the client's IP reaches SQL only as a keyed hash (`p_client_hash`) for its own limits.
 *
 * Nothing of the form is logged: not a name, not an address, not the reference.
 */
import {
  applicationSubmitRequestSchema,
  type ApplicationFunctionInput,
  type ApplicationSubmitResponse,
  type ApplicationTokenResponse,
} from '../../contracts/functions.ts';
import type { Config } from '../_shared/core/config.ts';
import { EdgeError } from '../_shared/core/errors.ts';
import { constantTimeEqual, hmacHex } from '../_shared/core/hmac.ts';
import { callRpc, takeCounter, type RpcClient } from '../_shared/core/signupCounters.ts';
import { verifyHuman, type Fetch } from '../_shared/core/turnstile.ts';
import { clientIp } from '../_shared/deno/clients.ts';
import { allowedOrigins, loadConfig, type Env } from '../_shared/deno/env.ts';
import { handle } from '../_shared/deno/serve.ts';

/** The fastest a person fills the form, and how long a token lives. */
export const MIN_FILL_MS = 20_000;
export const TOKEN_TTL_MS = 6 * 60 * 60 * 1000;
const IP_CALLS_PER_HOUR = 30;
const TOKEN_PURPOSE = 'application-form';
const FORM_EXPIRED = 'applyDb.errors.formExpired';

export interface ApplicationSubmitDeps {
  service: () => RpcClient;
  now?: () => number;
  write?: (line: string) => void;
  /** Reaches Cloudflare's siteverify (tests stub it). */
  fetch?: Fetch;
}

/** `<issued ms>.<hmac>`: the server's own clock, signed, so the browser cannot move it. */
export async function issueToken(pepper: string, now: number): Promise<string> {
  const issued = String(Math.floor(now));
  return `${issued}.${await hmacHex(pepper, `${TOKEN_PURPOSE}:${issued}`)}`;
}

/** Whether the token is ours and the form was open for a human time. */
export async function tokenOk(pepper: string, token: string, now: number): Promise<boolean> {
  const match = /^(\d{10,16})\.([0-9a-f]{64})$/.exec(token);
  if (!match) return false;
  const [, issued, signature] = match as unknown as [string, string, string];
  const expected = await hmacHex(pepper, `${TOKEN_PURPOSE}:${issued}`);
  if (!constantTimeEqual(signature, expected)) return false;
  const age = now - Number(issued);
  return age >= MIN_FILL_MS && age <= TOKEN_TTL_MS;
}

/** The form as `service_application_submit` reads it (camelCase keys, empty fields left out). */
export function sqlInput(input: ApplicationFunctionInput): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (value === undefined) continue;
    out[key] = typeof value === 'string' ? value.trim() : value;
  }
  return out;
}

export function applicationSubmitHandler(env: Env, deps: ApplicationSubmitDeps) {
  const now = deps.now ?? Date.now;
  return handle(
    {
      name: 'application-submit',
      methods: ['POST'],
      origins: allowedOrigins(env),
      schema: applicationSubmitRequestSchema,
      ...(deps.write && { write: deps.write }),
    },
    async ({ req, body, log }): Promise<ApplicationTokenResponse | ApplicationSubmitResponse> => {
      let config: Config;
      let pepper: string;
      let service: RpcClient;
      try {
        config = loadConfig(env);
        if (!config.CODE_HMAC_PEPPER) throw new Error('CODE_HMAC_PEPPER');
        pepper = config.CODE_HMAC_PEPPER;
        service = deps.service();
      } catch {
        log.error('configuration_invalid');
        throw new EdgeError('edgeErrors.errors.notConfigured', 503);
      }
      const ip = clientIp(req, env);
      if (ip) {
        await takeCounter(
          service,
          pepper,
          { kind: 'fn_ip', subject: ip, max: IP_CALLS_PER_HOUR, unit: 'hour' },
          now,
        );
      }
      if (body.action === 'token') return { token: await issueToken(pepper, now()) };

      // The honeypot and the token get one answer, so a robot learns nothing of which failed.
      if (body.website.trim() !== '' || !(await tokenOk(pepper, body.token, now()))) {
        log.info('form_refused');
        throw new EdgeError(FORM_EXPIRED, 422);
      }
      await verifyHuman(config, body.turnstileToken, ip, log, deps.fetch);
      const clientHash = await hmacHex(pepper, `application-client:${ip ?? 'unknown'}`);
      const answer = (await callRpc(service, 'service_application_submit', {
        p_input: sqlInput(body.input),
        p_client_hash: clientHash,
      })) as ApplicationSubmitResponse;
      log.info('application_submitted');
      return { reference: answer.reference };
    },
  );
}
