import type { RpcClient } from '../_shared/core/signupCounters.ts';
import { claimsVerifier, serviceClient } from '../_shared/deno/clients.ts';
import { geoLoader, type GeoStorage } from '../_shared/deno/geoStore.ts';
import { usageSessionHandler } from './flow.ts';

const env = Deno.env.toObject();
const service = () => serviceClient(env) as unknown as RpcClient & GeoStorage;

Deno.serve(
  usageSessionHandler(env, {
    service,
    verify: claimsVerifier(env),
    geo: geoLoader(service),
  }),
);
