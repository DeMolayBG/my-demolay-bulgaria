/** The opening of every call of an anonymous form function: configuration and the per-IP counter. */
import type { Config } from '../core/config.ts';
import { EdgeError } from '../core/errors.ts';
import { ipRateKey } from '../core/ip.ts';
import type { Logger } from '../core/log.ts';
import { takeCounter, type RpcClient } from '../core/signupCounters.ts';
import { clientIp } from './clients.ts';
import { loadConfig, type Env } from './env.ts';

const IP_CALLS_PER_HOUR = 30;

export interface FormCall {
  config: Config;
  pepper: string;
  service: RpcClient;
  ip: string | null;
}

/** 503 `notConfigured` when the function cannot work: no valid environment, pepper or database. */
export function formSetup(env: Env, req: Request, service: () => RpcClient, log: Logger): FormCall {
  try {
    const config = loadConfig(env);
    if (!config.CODE_HMAC_PEPPER) throw new Error('CODE_HMAC_PEPPER');
    return { config, pepper: config.CODE_HMAC_PEPPER, service: service(), ip: clientIp(req, env) };
  } catch {
    log.error('configuration_invalid');
    throw new EdgeError('edgeErrors.errors.notConfigured', 503);
  }
}

/** One call of this address (an IPv6 address: its /64) within the hour; `subject` names it in the counter (hashed there). */
export async function countFormCall(
  call: FormCall,
  subject: (ip: string) => string,
  now: () => number,
): Promise<void> {
  if (!call.ip) return;
  await takeCounter(
    call.service,
    call.pepper,
    { kind: 'fn_ip', subject: subject(ipRateKey(call.ip)), max: IP_CALLS_PER_HOUR, unit: 'hour' },
    now,
  );
}
