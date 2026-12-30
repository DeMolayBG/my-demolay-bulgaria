/** The configuration of the running function, from its environment. */
import { parseConfig, type Config } from '../core/config.ts';

export type Env = Record<string, string | undefined>;

export function loadConfig(env: Env = Deno.env.toObject()): Config {
  return parseConfig(env);
}

const originList = (value: string | undefined): string[] =>
  (value ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

/** The allowed origins, read on their own so CORS works even when the rest is mis-configured. */
export function allowedOrigins(env: Env): string[] {
  return originList(env.APP_ORIGINS);
}

/** The origins of the public website: `enquiry-submit` answers these and no other. */
export function webOrigins(env: Env): string[] {
  return originList(env.WEB_ORIGINS);
}
