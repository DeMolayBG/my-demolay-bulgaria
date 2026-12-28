import { serviceClient } from '../_shared/deno/clients.ts';
import type { RpcClient } from '../_shared/core/signupCounters.ts';
import { applicationSubmitHandler } from './flow.ts';

const env = Deno.env.toObject();

Deno.serve(
  applicationSubmitHandler(env, {
    service: () => serviceClient(env) as unknown as RpcClient,
  }),
);
