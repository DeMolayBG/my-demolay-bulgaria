import { serviceClient } from '../_shared/deno/clients.ts';
import type { RpcClient } from '../_shared/core/signupCounters.ts';
import { enquirySubmitHandler } from './flow.ts';

const env = Deno.env.toObject();

Deno.serve(
  enquirySubmitHandler(env, {
    service: () => serviceClient(env) as unknown as RpcClient,
  }),
);
