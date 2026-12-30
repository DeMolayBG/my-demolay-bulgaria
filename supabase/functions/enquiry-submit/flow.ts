/**
 * `POST enquiry-submit` (anonymous): the enquiry form of the public website (M5.3). SQL validates and
 * stores (`service_enquiry_submit`); this function only keeps robots out, with the guards of
 * `application-submit`:
 *
 * - it answers a page of `WEB_ORIGINS` only (the website is not in `APP_ORIGINS`, so it can call no
 *   other function);
 * - `token` answers a signed start time; `submit` refuses a form sent sooner than 5 seconds after it,
 *   or more than 6 hours after it;
 * - the honeypot field (`website`) must be empty; Turnstile when the project has it on (production
 *   refuses to work without it); a per-IP call counter;
 * - every failed robot check gets one answer, so a robot learns nothing;
 * - the client's IP reaches SQL only as a keyed hash (`p_client_hash`) for its own limits.
 *
 * `ENQUIRY_UNDER_14` decides whether a boy of 12 or 13 may write himself.
 *
 * Nothing of the form is logged.
 */
import {
  enquirySubmitRequestSchema,
  type EnquirySubmitRequest,
  type EnquiryTokenResponse,
} from '../../contracts/functions.ts';
import type { Config } from '../_shared/core/config.ts';
import { EdgeError } from '../_shared/core/errors.ts';
import { formFields, formTokenOk, issueFormToken } from '../_shared/core/formGuard.ts';
import { hmacHex } from '../_shared/core/hmac.ts';
import { callRpc, type RpcClient } from '../_shared/core/signupCounters.ts';
import { humanCheckMode, verifyHuman, type Fetch } from '../_shared/core/turnstile.ts';
import { webOrigins, type Env } from '../_shared/deno/env.ts';
import { countFormCall, formSetup } from '../_shared/deno/formGuard.ts';
import { handle } from '../_shared/deno/serve.ts';

export const MIN_FILL_MS = 5_000;
export const TOKEN_TTL_MS = 6 * 60 * 60 * 1000;
const RULES = { purpose: 'enquiry-form', minFillMs: MIN_FILL_MS, ttlMs: TOKEN_TTL_MS };

export interface EnquirySubmitDeps {
  service: () => RpcClient;
  now?: () => number;
  write?: (line: string) => void;
  /** Reaches Cloudflare's siteverify (tests stub it). */
  fetch?: Fetch;
}

/** The one answer of every failed robot check, the same as for a malformed request. */
const refused = () => new EdgeError('edgeErrors.errors.invalidRequest', 422);

/** `on` or `off`; unset is on outside production, and any other value is off. */
export function under14Allowed(env: Env, dmEnv: Config['DM_ENV']): boolean {
  const value = env.ENQUIRY_UNDER_14?.trim();
  return value ? value === 'on' : dmEnv !== 'production';
}

export function enquirySubmitHandler(env: Env, deps: EnquirySubmitDeps) {
  const now = deps.now ?? Date.now;
  return handle<EnquirySubmitRequest>(
    {
      name: 'enquiry-submit',
      methods: ['POST'],
      origins: webOrigins(env),
      schema: enquirySubmitRequestSchema,
      ...(deps.write && { write: deps.write }),
    },
    async ({ req, body, log }): Promise<EnquiryTokenResponse | { received: true }> => {
      // `handle` refuses a foreign origin; a call with none is not from the website either.
      if (req.headers.get('origin') === null) {
        throw new EdgeError('edgeErrors.errors.originNotAllowed', 403);
      }
      const call = formSetup(env, req, deps.service, log);
      const { config, pepper, service, ip } = call;
      // Production without a Turnstile secret hands out no token and takes no form.
      if (humanCheckMode(config) === 'refuse') {
        log.error('turnstile_not_configured');
        throw new EdgeError('edgeErrors.errors.notConfigured', 503);
      }
      // Its own subject, so that the form of the member app does not share this hour's calls.
      await countFormCall(call, (address) => `enquiry:${address}`, now);
      const under14 = under14Allowed(env, config.DM_ENV);
      if (body.action === 'token') {
        return { token: await issueFormToken(pepper, RULES, now()), under14 };
      }

      if (body.website.trim() !== '' || !(await formTokenOk(pepper, RULES, body.token, now()))) {
        log.info('form_refused');
        throw refused();
      }
      try {
        await verifyHuman(config, body.turnstileToken, ip, log, deps.fetch);
      } catch (error) {
        if (error instanceof EdgeError && error.status === 403) throw refused();
        throw error;
      }
      if (body.input.ageBand === '12_13' && !under14) {
        throw new EdgeError('enquiriesDb.errors.invalidInput', 422, { field: 'ageBand' });
      }
      await callRpc(service, 'service_enquiry_submit', {
        p_input: formFields(body.input),
        p_client_hash: await hmacHex(pepper, `enquiry-client:${ip ?? 'unknown'}`),
      });
      log.info('enquiry_submitted');
      return { received: true };
    },
  );
}
