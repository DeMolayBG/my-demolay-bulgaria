/**
 * The website's gate and recipients check (M5.8) against a fake site: each step passes on a healthy
 * one and fails on a broken one, nothing is written to a database without the fictional fixtures, and
 * no setting reaches the output. The real run is against a local stack or staging.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '../..');
const load = <T>(script: string) => import(path.join(root, script)) as Promise<T>;

interface Config {
  local: boolean;
  url: string;
  functionsUrl: string;
  webUrl: string;
  publishableKey: string;
  appOrigins: string[];
  turnstileToken: string;
  enquiryName: string | null;
  personas: Record<string, { email: string; password: string }>;
}

const gate = await load<{
  ROUTES: string[];
  runWebGate: (
    config: Config,
    deps: { fetch: typeof fetch; sleep: () => Promise<void>; log: (line: string) => void },
  ) => Promise<{ passed: number; failed: number }>;
  loadWebConfig: (options: {
    argv: string[];
    env: Record<string, string>;
  }) => Promise<{ webUrl: string }>;
}>('scripts/web-gate.mjs');

const recipients = await load<{
  SQL: string;
  parseRows: (text: string) => { role: string; chapter: string; count: number }[];
  report: (rows: { role: string; chapter: string; count: number }[]) => {
    lines: string[];
    ok: boolean;
  };
  connection: (address: string) => { url: string; password: string };
}>('scripts/web-recipients.mjs');

const WEB = 'https://web.example.org';
const CONFIG: Config = {
  local: false,
  url: 'https://project.example.org',
  functionsUrl: 'https://project.example.org/functions/v1',
  webUrl: WEB,
  publishableKey: 'publishable-key-value',
  appOrigins: ['https://app.example.org'],
  turnstileToken: 'dummy',
  enquiryName: null,
  personas: { 'u-advisor': { email: 'advisor@example.org', password: 'a-password' } },
};

interface Faults {
  indexable?: boolean;
  anyOrigin?: boolean;
  realData?: boolean;
  email?: boolean;
  unsafeInline?: boolean;
}

/** A healthy site, function and database, unless a fault says otherwise. Records the writes. */
function fake(faults: Faults = {}) {
  const writes: string[] = [];
  const enquiries: { id: string; firstName: string; status: string }[] = [];
  const paths = ['bg', 'en'].flatMap((lang) =>
    [...gate.ROUTES, '/chapters/sofia'].map((r) => (r === '/' ? `/${lang}` : `/${lang}${r}`)),
  );
  const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), { status, headers });

  const send = (input: string, init: RequestInit = {}) => {
    const url = new URL(input);
    const headers = new Headers(init.headers);
    const body = typeof init.body === 'string' ? (JSON.parse(init.body) as never) : null;
    if (url.origin === WEB) {
      if (url.pathname === '/') {
        return new Response(null, { status: 307, headers: { location: '/bg' } });
      }
      if (url.pathname === '/sitemap.xml') {
        return new Response(paths.map((p) => `<loc>${WEB}${p}</loc>`).join(''));
      }
      if (url.pathname === '/robots.txt') return new Response('User-Agent: *\nDisallow: /\n');
      const turnstile = url.pathname.endsWith('/join') ? ' https://challenges.cloudflare.com' : '';
      const script = faults.unsafeInline ? " 'unsafe-inline'" : " 'nonce-abc'";
      return new Response(
        `<html lang="${url.pathname.slice(1, 3)}">` +
          `<meta name="robots" content="${faults.indexable ? 'index' : 'noindex, nofollow'}"/>` +
          (faults.email ? 'office@demolay.bg' : 'name@example.com'),
        {
          headers: {
            'x-content-type-options': 'nosniff',
            'referrer-policy': 'strict-origin-when-cross-origin',
            'x-frame-options': 'DENY',
            'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
            'strict-transport-security': 'max-age=63072000; includeSubDomains',
            'cross-origin-opener-policy': 'same-origin',
            'cross-origin-resource-policy': 'same-origin',
            'content-security-policy': `script-src 'self'${script}${turnstile}; frame-ancestors 'none'`,
          },
        },
      );
    }
    if (url.pathname === '/functions/v1/enquiry-submit') {
      const origin = headers.get('origin');
      if (origin !== WEB && !faults.anyOrigin) {
        return json({ error: { key: 'edgeErrors.errors.originNotAllowed' } }, 403);
      }
      const cors = { 'access-control-allow-origin': origin ?? '' };
      const request = body as unknown as { action: string; input?: { firstName: string } };
      if (request.action === 'token') return json({ token: 't', under14: true }, 200, cors);
      writes.push('submit');
      enquiries.push({ id: 'e1', firstName: request.input!.firstName, status: 'new' });
      return json({ received: true }, 200, cors);
    }
    if (url.pathname === '/auth/v1/token') return json({ access_token: 'token' });
    const rpc = url.pathname.split('/').at(-1);
    if (rpc === 'chapter_list') return json([{ isFictional: !faults.realData }]);
    if (rpc === 'enquiry_list') return json({ items: enquiries });
    if (rpc === 'enquiry_get') return json(enquiries[0]);
    writes.push(rpc!);
    if (rpc === 'enquiry_set_status') enquiries[0]!.status = 'answered';
    return json({});
  };
  const fetcher = ((input: string, init?: RequestInit) =>
    Promise.resolve(send(input, init))) as typeof fetch;
  return { fetch: fetcher, writes };
}

async function run(faults: Faults = {}, config: Config = CONFIG) {
  const site = fake(faults);
  const lines: string[] = [];
  const result = await gate.runWebGate(config, {
    fetch: site.fetch,
    sleep: () => Promise.resolve(),
    log: (line) => lines.push(line),
  });
  return { result, lines, writes: site.writes };
}

describe('the website gate', () => {
  it('walks the routes of the website', () => {
    const source = readFileSync(path.join(root, 'apps/web/src/lib/routes.ts'), 'utf8');
    const list = /WEB_ROUTES = \[([^\]]*)\]/.exec(source)![1]!;
    expect(gate.ROUTES).toEqual([...list.matchAll(/'([^']+)'/g)].map((m) => m[1]));
  });

  it('passes a healthy site and removes the enquiry it sent', async () => {
    const { result, lines, writes } = await run();
    expect(lines.filter((l) => l.startsWith('FAIL'))).toEqual([]);
    expect(result).toEqual({ passed: 6, failed: 0 });
    expect(writes).toEqual(['submit', 'enquiry_set_status', 'enquiry_delete']);
    for (const secret of [CONFIG.url, CONFIG.publishableKey, 'a-password', 'advisor@example.org']) {
      expect(lines.join('\n')).not.toContain(secret);
    }
  });

  it.each([
    ['indexable', 'noindex'],
    ['anyOrigin', 'forged origin'],
    ['email', 'pages and languages'],
    ['unsafeInline', 'security headers'],
  ] as const)('fails a site that is %s', async (fault, step) => {
    const { result, lines } = await run({ [fault]: true });
    expect(result.failed).toBeGreaterThan(0);
    expect(lines.some((l) => l.startsWith('FAIL') && l.includes(step))).toBe(true);
  });

  it('writes nothing to a database without the fictional fixtures', async () => {
    const { result, writes } = await run({ realData: true });
    expect(result.failed).toBe(1);
    expect(writes).toEqual([]);
  });

  it('only looks at an enquiry sent by hand', async () => {
    const { result, writes } = await run({}, { ...CONFIG, enquiryName: 'Nobody' });
    expect(result.failed).toBe(1);
    expect(writes).toEqual([]);
  });

  it('needs to be told where to run', async () => {
    await expect(gate.loadWebConfig({ argv: [], env: {} })).rejects.toThrow('--local or --staging');
    await expect(gate.loadWebConfig({ argv: ['--staging'], env: {} })).rejects.toThrow(
      'GATE_WEB_URL',
    );
  });
});

describe('the recipients check', () => {
  it('only reads', () => {
    expect(recipients.SQL).toMatch(/begin transaction read only;[\s\S]*rollback;/);
  });

  it('prints counts by role and chapter, and needs a national recipient', () => {
    const rows = recipients.parseRows(
      'BEGIN\nexec_director||0\nnat_sec||1\nch_chairman|Demo|0\nROLLBACK\n',
    );
    const { lines, ok } = recipients.report(rows);
    expect(ok).toBe(true);
    expect(lines).toContain('MISSING  Executive Officer: 0 account(s)');
    expect(lines).toContain('MISSING  Chairman, Demo: 0 account(s)');
    expect(recipients.report(recipients.parseRows('nat_sec||0\nch_chairman|Demo|2')).ok).toBe(
      false,
    );
  });

  it('keeps the password off the command line', () => {
    expect(
      recipients.connection(`postgresql://postgres:${'p%40ss'}@db.example.org:5432/postgres`),
    ).toEqual({ url: 'postgresql://postgres@db.example.org:5432/postgres', password: 'p@ss' });
    expect(() => recipients.connection('https://example.org')).toThrow('postgresql://');
  });
});
