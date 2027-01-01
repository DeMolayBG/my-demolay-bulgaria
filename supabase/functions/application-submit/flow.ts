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
import { EdgeError } from '../_shared/core/errors.ts';
import { formFields, formTokenOk, issueFormToken } from '../_shared/core/formGuard.ts';
import { hmacHex } from '../_shared/core/hmac.ts';
import { callRpc, type RpcClient } from '../_shared/core/signupCounters.ts';
import { verifyHuman, type Fetch } from '../_shared/core/turnstile.ts';
import { allowedOrigins, type Env } from '../_shared/deno/env.ts';
import { countFormCall, formSetup } from '../_shared/deno/formGuard.ts';
import { handle } from '../_shared/deno/serve.ts';

/** The fastest a person fills the form, and how long a token lives. */
export const MIN_FILL_MS = 20_000;
export const TOKEN_TTL_MS = 6 * 60 * 60 * 1000;
const RULES = { purpose: 'application-form', minFillMs: MIN_FILL_MS, ttlMs: TOKEN_TTL_MS };
const FORM_EXPIRED = 'applyDb.errors.formExpired';

export interface ApplicationSubmitDeps {
  service: () => RpcClient;
  now?: () => number;
  write?: (line: string) => void;
  /** Reaches Cloudflare's siteverify (tests stub it). */
  fetch?: Fetch;
}

export const issueToken = (pepper: string, now: number): Promise<string> =>
  issueFormToken(pepper, RULES, now);

export const tokenOk = (pepper: string, token: string, now: number): Promise<boolean> =>
  formTokenOk(pepper, RULES, token, now);

/** The form as `service_application_submit` reads it (camelCase keys, empty fields left out). */
export function sqlInput(input: ApplicationFunctionInput): Record<string, unknown> {
  return formFields(input);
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
      const call = formSetup(env, req, deps.service, log);
      const { config, pepper, service, ip } = call;
      await countFormCall(call, (address) => address, now);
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
