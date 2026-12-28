import { serviceClient } from '../_shared/deno/clients.ts';
import { pushSendHandler } from './handler.ts';

const env = Deno.env.toObject();

Deno.serve(
  pushSendHandler(env, () => serviceClient(env), { fetch: (url, init) => fetch(url, init) }),
);
