import { claimsVerifier, serviceClient } from '../_shared/deno/clients.ts';
import { scrubCodecs } from './codecs.ts';
import { imageScrubHandler, type ScrubService } from './flow.ts';

const env = Deno.env.toObject();

Deno.serve(
  imageScrubHandler(env, {
    service: () => serviceClient(env) as unknown as ScrubService,
    verify: claimsVerifier(env),
    codecs: scrubCodecs,
  }),
);
