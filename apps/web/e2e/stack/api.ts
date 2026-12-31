import { execFileSync } from 'node:child_process';

import { persona, slot, stack } from './env';

/* The member app's calls, as the member app makes them: PostgREST with a persona's own token. */

async function post(path: string, body: unknown, token?: string) {
  const { url, publishableKey } = stack();
  const response = await fetch(`${url}${path}`, {
    method: 'POST',
    headers: {
      apikey: publishableKey,
      authorization: `Bearer ${token ?? publishableKey}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, json: (text ? JSON.parse(text) : null) as unknown };
}

export async function signIn(key: string) {
  const answer = await post('/auth/v1/token?grant_type=password', persona(key));
  if (answer.status !== 200) throw new Error(`sign-in of ${key} answered ${answer.status}`);
  const token = (answer.json as { access_token: string }).access_token;
  return async function rpc<T = unknown>(name: string, args: Record<string, unknown>): Promise<T> {
    const result = await post(`/rest/v1/rpc/${name}`, args, token);
    if (result.status >= 300) {
      const { message } = (result.json ?? {}) as { message?: string };
      throw new Error(`${name} as ${key} answered ${result.status} ${message ?? ''}`);
    }
    return result.json as T;
  };
}

/** The hourly and daily limits of this machine, so that a second run is not refused. */
export function resetLimits() {
  execFileSync(
    'docker',
    [
      'exec',
      '-i',
      `supabase_db_dm-slot${slot()}`,
      'psql',
      '-U',
      'postgres',
      '-X',
      '-q',
      '-v',
      'ON_ERROR_STOP=1',
    ],
    { input: 'delete from public.service_counters; delete from public.rate_limits;' },
  );
}
