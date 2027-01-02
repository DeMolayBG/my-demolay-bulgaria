import { createClient } from '@supabase/supabase-js';

/**
 * The clients of the launch script. `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and (to send) `CRON_SECRET` come
 * from the environment only, never from a file in the repository, and are never printed.
 */
export class LaunchAbort extends Error {
  readonly details: string[];
  readonly status?: number;
  constructor(message: string, details: string[] = [], status?: number) {
    super(message);
    this.name = 'LaunchAbort';
    this.details = details;
    if (status !== undefined) this.status = status;
  }
}

export interface LaunchEnv {
  url: string;
  key: string;
  cronSecret: string | null;
}

export function readLaunchEnv(
  env: Record<string, string | undefined>,
  options: { send: boolean },
): LaunchEnv {
  const url = env.SUPABASE_URL?.trim() ?? '';
  const key = env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? '';
  const cronSecret = env.CRON_SECRET?.trim() ?? '';
  const missing = [
    url === '' ? 'SUPABASE_URL' : '',
    key === '' ? 'SUPABASE_SERVICE_ROLE_KEY' : '',
    options.send && cronSecret === '' ? 'CRON_SECRET' : '',
  ].filter(Boolean);
  if (missing.length > 0) throw new LaunchAbort('Environment variables are missing', missing);
  return { url, key, cronSecret: cronSecret || null };
}

/** The project reference: the first label of the host (`<ref>.supabase.co`). */
export function projectRef(url: string): string {
  try {
    return new URL(url).hostname.split('.')[0] ?? '';
  } catch {
    return '';
  }
}

/** `a***@example.org`: enough to recognise one's own address, never the whole of it. */
export function maskEmail(email: string): string {
  const [local = '', domain = ''] = email.split('@');
  return `${local.slice(0, 1)}***@${domain}`;
}

export interface LaunchClient {
  /** A service-role RPC; a refusal keeps only its code, because a message can quote a row. */
  rpc: (fn: string, args: Record<string, unknown>) => Promise<unknown>;
  /** The user id of the system administrator by email; SQL checks `system.manage` on every call. */
  resolveActor: (email: string) => Promise<string>;
  /** `POST claim-send` with the operator key. The answer, or a LaunchAbort with the error key and status. */
  claimSend: (body: Record<string, unknown>) => Promise<unknown>;
}

export function createLaunchClient(env: LaunchEnv, fetchImpl: typeof fetch = fetch): LaunchClient {
  const supabase = createClient(env.url, env.key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return {
    async rpc(fn, args) {
      const { data, error } = await supabase.rpc(fn, args);
      if (error) {
        throw new LaunchAbort(
          `The database refused ${fn}`,
          [
            error.code ?? 'no code',
            error.message?.startsWith('dbCore.') || error.message?.startsWith('peopleDb.')
              ? error.message
              : '',
          ].filter(Boolean),
        );
      }
      return data;
    },
    async resolveActor(email) {
      const wanted = email.trim().toLowerCase();
      for (let page = 1; page <= 50; page += 1) {
        const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 200 });
        if (error) {
          throw new LaunchAbort('The actor could not be looked up', [error.code ?? 'no code']);
        }
        const hit = data.users.find((u) => u.email?.toLowerCase() === wanted);
        if (hit) return hit.id;
        if (data.users.length < 200) break;
      }
      throw new LaunchAbort('The actor email matches no account');
    },
    async claimSend(body) {
      if (!env.cronSecret) throw new LaunchAbort('CRON_SECRET is not set');
      const response = await fetchImpl(`${env.url.replace(/\/+$/, '')}/functions/v1/claim-send`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-dm-cron-key': env.cronSecret },
        body: JSON.stringify(body),
      });
      const text = await response.text();
      let json: unknown = null;
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }
      if (!response.ok) {
        const key = (json as { error?: { key?: unknown } } | null)?.error?.key;
        throw new LaunchAbort(
          'claim-send refused the chunk',
          [typeof key === 'string' ? key : 'no key', `HTTP ${response.status}`],
          response.status,
        );
      }
      return json;
    },
  };
}
