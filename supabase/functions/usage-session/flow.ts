/**
 * `POST usage-session` (signed-in member, once per sign-in; M2g.7). Stores one sign-in session with the
 * client address from the platform header (never from the body, which is not read), the city and
 * country from the self-hosted geo database and a short browser and device summary. A missing or
 * broken geo database stores the session without a place; the app ignores any failure, so a sign-in
 * never fails because of this function. Nothing about the address, the place or the user agent is
 * logged.
 */
import type { UsageSessionResponse } from '../../contracts/functions.ts';
import { EdgeError } from '../_shared/core/errors.ts';
import type { GeoDatabase } from '../_shared/core/geo.ts';
import { parseIp } from '../_shared/core/ip.ts';
import { callRpc, type RpcClient } from '../_shared/core/signupCounters.ts';
import { parseUserAgent } from '../_shared/core/userAgent.ts';
import { clientIp, requireUser, type ClaimsVerifier } from '../_shared/deno/clients.ts';
import { allowedOrigins, type Env } from '../_shared/deno/env.ts';
import { handle } from '../_shared/deno/serve.ts';

export interface UsageSessionDeps {
  service: () => RpcClient;
  verify: ClaimsVerifier;
  /** The loaded geo database, or null when none is stored yet. A throw is treated as null. */
  geo: () => Promise<GeoDatabase | null>;
  write?: (line: string) => void;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function usageSessionHandler(env: Env, deps: UsageSessionDeps) {
  return handle(
    {
      name: 'usage-session',
      methods: ['POST'],
      origins: allowedOrigins(env),
      ...(deps.write && { write: deps.write }),
    },
    async ({ req, log }): Promise<UsageSessionResponse> => {
      const { userId } = await requireUser(req, deps.verify);
      let service: RpcClient;
      try {
        service = deps.service();
      } catch {
        log.error('configuration_invalid');
        throw new EdgeError('edgeErrors.errors.notConfigured', 503);
      }
      const address = clientIp(req, env);
      const ip = parseIp(address) ? address : null;
      let place = null;
      if (ip) {
        try {
          place = (await deps.geo())?.lookup(ip) ?? null;
        } catch {
          // The geo database is optional: the session is stored without a place.
          log.warn('geo_unavailable');
        }
      }
      const agent = parseUserAgent(req.headers.get('user-agent'));
      const answer = (await callRpc(service, 'service_usage_record_session', {
        p_user: userId,
        p_ip: ip,
        p_country: place?.country_code ?? null,
        p_region: place?.region ?? null,
        p_city: place?.city ?? null,
        p_lat: place?.lat ?? null,
        p_lon: place?.lon ?? null,
        p_ua_family: agent.family,
        p_device: agent.device,
      })) as { sessionId?: unknown } | null;
      const sessionId = answer?.sessionId;
      if (typeof sessionId !== 'string' || !UUID.test(sessionId)) {
        log.error('unexpected_answer');
        throw new EdgeError('edgeErrors.errors.serverError', 500);
      }
      return { sessionId };
    },
  );
}
