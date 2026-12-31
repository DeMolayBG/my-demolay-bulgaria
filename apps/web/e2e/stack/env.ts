import { readFileSync } from 'node:fs';
import path from 'node:path';

/*
 * The local full stack of `DM_SLOT`, as `npm run stack:prepare` wrote it. Only hosts of this machine
 * are accepted and no variable of the environment can point the suite anywhere else.
 */
const ROOT = path.resolve(import.meta.dirname, '../../../..');

export function slot(): number {
  const value = Number(process.env.DM_SLOT);
  if (!Number.isInteger(value) || value < 1 || value > 11) {
    throw new Error('DM_SLOT is required (1 to 11), for example: export DM_SLOT=9 DM_STACK=full');
  }
  return value;
}

export interface Stack {
  url: string;
  publishableKey: string;
  serviceKey: string;
}

export function stack(): Stack {
  const file = path.join(ROOT, '.db-slots', String(slot()), 'stack.env');
  const values = new Map(
    readFileSync(file, 'utf8')
      .split('\n')
      .filter((line) => line.includes('='))
      .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
  );
  const url = values.get('SUPABASE_URL') ?? '';
  if (!['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) {
    throw new Error('stack.env does not point at this machine');
  }
  return {
    url,
    publishableKey: values.get('SUPABASE_ANON_KEY') ?? '',
    serviceKey: values.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
  };
}

export function persona(key: string): { email: string; password: string } {
  const read = (file: string) => JSON.parse(readFileSync(path.join(ROOT, file), 'utf8')) as unknown;
  const table = read(`.db-slots/${slot()}/personas.json`) as Record<string, { email: string }>;
  const { password } = read('supabase/fixtures/e2e-credentials.json') as { password: string };
  const record = table[key];
  if (!record) throw new Error(`unknown persona ${key}`);
  return { email: record.email, password };
}
