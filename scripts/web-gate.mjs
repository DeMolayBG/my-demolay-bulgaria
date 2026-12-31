#!/usr/bin/env node
// The website's gate (docs/milestones/M5.md, M5.8; docs/WEBSITE.md).
//
//   DM_SLOT=9 node scripts/web-gate.mjs --local      a prepared full stack, the site on GATE_WEB_URL
//                                                    (default http://localhost:3000)
//   GATE_WEB_URL=https://... node scripts/web-gate.mjs --staging
//                                                    staging, settings from .env.staging.local
//
// Every step prints PASS, FAIL or SKIP; any FAIL or SKIP gives a non-zero exit. No key, password or
// address of the settings is printed. The one step that writes (an enquiry) runs only against a
// database with the fictional fixtures, and deletes what it made.
// GATE_TURNSTILE_TOKEN is the token sent to the function (default: the dummy token Cloudflare's test
// keys accept). With a real Turnstile secret on staging no script can send the form: send it by hand,
// and name its first name in GATE_ENQUIRY_NAME so that the gate looks for it instead of sending one.
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

import { check, createApi, GateError, loadConfig, ROOT, scrub } from './staging-gate.mjs';
import { psql } from './lib/stack.mjs';
import { assertStagingProject, loadStagingEnv, need, projectKeys } from './lib/staging.mjs';
import { readPasswords } from './staging-personas.mjs';

/** Every page with a fixed address (apps/web/src/lib/routes.ts; a test compares them). */
export const ROUTES = [
  '/',
  '/about',
  '/programmes',
  '/chapters',
  '/news',
  '/events',
  '/charity',
  '/donate',
  '/parents',
  '/join',
  '/privacy',
];
const LANGS = ['bg', 'en'];
const CHAPTER_1 = 'c0a00000-0000-4000-8000-000000000001';
const BAD_ORIGIN = 'https://not-allowed.example.org';
const DUMMY_TURNSTILE = 'XXXX.DUMMY.TOKEN.XXXX';
/** The function refuses a form sent sooner than 5 seconds after its token. */
const FILL_MS = 6_000;
const EMAIL =
  /[A-Za-z0-9._%+-]+@(?!example\.)[A-Za-z0-9-]+\.[A-Za-z]{2,}(?!\w)(?<!\.(png|jpg|webp))/;

/** The headers of apps/web/next.config.ts. */
const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-frame-options': 'DENY',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'strict-transport-security': 'max-age=63072000; includeSubDomains',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
};

const trimSlash = (value) => value.replace(/\/+$/, '');

export async function loadWebConfig({ argv, env, root = ROOT, deps = {} }) {
  const extra = {
    turnstileToken: env.GATE_TURNSTILE_TOKEN || DUMMY_TURNSTILE,
    enquiryName: env.GATE_ENQUIRY_NAME || null,
  };
  if (argv.includes('--local')) {
    const stack = (deps.loadConfig ?? loadConfig)({ local: true, env, root });
    return {
      ...stack,
      ...extra,
      webUrl: trimSlash(env.GATE_WEB_URL || 'http://localhost:3000'),
    };
  }
  check(argv.includes('--staging'), 'say --local or --staging');
  check(env.GATE_WEB_URL, 'missing GATE_WEB_URL (the website address)');
  const values = loadStagingEnv({ root, env });
  const ref = assertStagingProject(values, { root, requireLink: false });
  need(values, 'PERSONA_PASSWORDS', 'APP_ORIGINS');
  const keys = await (deps.projectKeys ?? projectKeys)(values, ref);
  return {
    ...extra,
    local: false,
    url: `https://${ref}.supabase.co`,
    functionsUrl: `https://${ref}.supabase.co/functions/v1`,
    publishableKey: keys.publishable,
    appOrigins: values.APP_ORIGINS.split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    personas: readPasswords(values),
    webUrl: trimSlash(env.GATE_WEB_URL),
  };
}

export function secretsOfWeb(config) {
  return [
    config.url,
    config.functionsUrl,
    config.publishableKey,
    ...(config.appOrigins ?? []),
    ...Object.values(config.personas).flatMap((p) => [p.password, p.email]),
  ]
    .filter((value) => typeof value === 'string' && value.length > 3)
    .sort((a, b) => b.length - a.length);
}

const get = async (context, url, init = {}) => {
  const response = await context.fetch(url, { redirect: 'manual', ...init });
  return { status: response.status, headers: response.headers, text: await response.text() };
};

export const STEPS = {
  async sitemap(context) {
    const { webUrl } = context.config;
    const answer = await get(context, `${webUrl}/sitemap.xml`);
    check(answer.status === 200, `sitemap.xml answered ${answer.status}`);
    const found = [...answer.text.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]));
    check(
      found.every((url) => url.origin === new URL(webUrl).origin),
      'the sitemap names another address: NEXT_PUBLIC_SITE_URL is wrong',
    );
    const paths = found.map((url) => url.pathname);
    const missing = ROUTES.flatMap((route) =>
      LANGS.map((lang) => (route === '/' ? `/${lang}` : `/${lang}${route}`)),
    ).filter((path) => !paths.includes(path));
    check(missing.length === 0, `the sitemap lacks ${missing.join(', ')}`);
    // The chapters come from the database, so this also shows that it was read.
    check(
      paths.some((path) => path.startsWith('/en/chapters/')),
      'no chapter in the sitemap: is the database reachable?',
    );
    context.paths = paths;
    return `${paths.length} addresses`;
  },

  async pages(context) {
    const { webUrl } = context.config;
    check(context.paths, 'no sitemap to walk (the sitemap step failed)');
    const home = await get(context, `${webUrl}/`);
    check(
      [301, 302, 307, 308].includes(home.status) &&
        new URL(home.headers.get('location') ?? '', webUrl).pathname === '/bg',
      `/ does not redirect to /bg (answered ${home.status})`,
    );
    const faults = [];
    for (const path of context.paths) {
      const answer = await get(context, `${webUrl}${path}`);
      context.pages.set(path, answer);
      if (answer.status !== 200) faults.push(`${path} answered ${answer.status}`);
      else if (!answer.text.includes(`<html lang="${path.slice(1, 3)}"`)) {
        faults.push(`${path} is not marked as ${path.slice(1, 3)}`);
      } else if (EMAIL.test(answer.text)) faults.push(`${path} holds an email address`);
    }
    check(faults.length === 0, faults.join('; '));
    return `${context.paths.length} pages answered 200 in their language, with no email address`;
  },

  async headers(context) {
    check(context.pages.size > 0, 'no pages (the pages step failed)');
    const faults = [];
    for (const [path, { headers }] of context.pages) {
      for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
        if (headers.get(name) !== value) faults.push(`${path}: ${name}`);
      }
      const policy = headers.get('content-security-policy') ?? '';
      const scripts = /script-src ([^;]*)/.exec(policy)?.[1] ?? '';
      if (!scripts.includes("'nonce-") || scripts.includes("'unsafe-inline'")) {
        faults.push(`${path}: script-src`);
      }
      if (!policy.includes("frame-ancestors 'none'")) faults.push(`${path}: frame-ancestors`);
      if (policy.includes('challenges.cloudflare.com') !== path.endsWith('/join')) {
        faults.push(`${path}: the Turnstile hosts belong to /join only`);
      }
      if (headers.get('set-cookie')) faults.push(`${path}: sets a cookie`);
      if (headers.get('x-powered-by')) faults.push(`${path}: x-powered-by`);
    }
    check(faults.length === 0, faults.slice(0, 10).join('; '));
    return 'security headers and policy on every page, no cookie';
  },

  async noindex(context) {
    check(context.pages.size > 0, 'no pages (the pages step failed)');
    const indexable = [...context.pages]
      .filter(([, { text }]) => !/<meta name="robots" content="noindex[^"]*"/.test(text))
      .map(([path]) => path);
    check(indexable.length === 0, `not marked noindex: ${indexable.slice(0, 10).join(', ')}`);
    const robots = await get(context, `${context.config.webUrl}/robots.txt`);
    check(
      robots.status === 200 && /^Disallow: \/\s*$/m.test(robots.text),
      'robots.txt does not refuse everything',
    );
    return 'every page noindex, robots.txt refuses all';
  },

  async origins(context) {
    const { api, config } = context;
    const token = (origin) =>
      api.fn('enquiry-submit', {
        method: 'POST',
        headers: origin ? { origin } : {},
        body: { action: 'token' },
      });
    // The member app is not the website either.
    for (const origin of [BAD_ORIGIN, ...config.appOrigins, null]) {
      const answer = await token(origin);
      check(
        answer.status === 403 && answer.json?.error?.key === 'edgeErrors.errors.originNotAllowed',
        `an origin that is not the website was not refused (answered ${answer.status})`,
      );
    }
    const allowed = await token(new URL(config.webUrl).origin);
    check(
      allowed.status === 200 && allowed.json?.token,
      `the website's origin answered ${allowed.status}: is it in WEB_ORIGINS?`,
    );
    // The local gateway answers CORS itself, so the echo is only meaningful hosted.
    check(
      config.local ||
        allowed.headers.get('access-control-allow-origin') === new URL(config.webUrl).origin,
      'the website origin is not echoed',
    );
    return 'forged, member app and missing origins refused';
  },

  async enquiry(context) {
    const { api, config } = context;
    const signIn = async (key) => {
      const persona = config.personas[key];
      check(persona, `the persona ${key} is not listed`);
      const answer = await api.signIn(persona.email, persona.password);
      check(answer.status === 200, `sign-in of ${key} answered ${answer.status}`);
      return answer.json.access_token;
    };
    const chairman = await signIn('u-advisor');
    const chapters = await api.ok('chapter_list', {}, chairman);
    check(
      chapters.some((chapter) => chapter.isFictional),
      'no fictional fixture data: this is not staging, nothing is written',
    );

    const byHand = config.enquiryName;
    const name = byHand ?? `Gate ${context.run}`;
    if (!byHand) {
      await context.resetLimits();
      const origin = new URL(config.webUrl).origin;
      const call = (body) =>
        api.fn('enquiry-submit', { method: 'POST', headers: { origin }, body });
      const token = await call({ action: 'token' });
      check(token.status === 200, `the token answered ${token.status}`);
      await context.sleep(FILL_MS);
      const sent = await call({
        action: 'submit',
        token: token.json.token,
        website: '',
        turnstileToken: config.turnstileToken,
        input: {
          enquirer: 'other',
          chapterId: CHAPTER_1,
          firstName: name,
          email: `gate-${context.run}@example.org`,
          message: 'A fictional message of the website gate.',
          locale: 'en',
          privacyAccepted: true,
        },
      });
      check(
        sent.status === 200 && sent.json?.received,
        `the enquiry answered ${sent.status} ${sent.json?.error?.key ?? ''} (with a real Turnstile secret, send it by hand and set GATE_ENQUIRY_NAME)`,
      );
    }

    const list = await api.ok('enquiry_list', { p_chapter: CHAPTER_1, p_limit: 100 }, chairman);
    const found = list.items.find((item) => item.firstName === name);
    check(found, 'the enquiry is not in the Chairman inbox of the first chapter');
    // One sent by hand belongs to the person who sent it: it is only looked at.
    if (byHand) return 'the enquiry sent by hand is in the inbox';
    try {
      await api.ok(
        'enquiry_set_status',
        { p_id: found.id, p_status: 'answered', p_request_id: randomUUID() },
        chairman,
      );
      const detail = await api.ok('enquiry_get', { p_id: found.id }, chairman);
      check(detail.status === 'answered', 'the enquiry was not marked answered');
    } finally {
      await api.ok('enquiry_delete', { p_id: found.id, p_request_id: randomUUID() }, chairman);
    }
    return 'sent, found in the inbox, marked answered and deleted';
  },
};

export const PLAN = [
  { name: 'sitemap', run: STEPS.sitemap },
  { name: 'pages and languages', run: STEPS.pages },
  { name: 'security headers', run: STEPS.headers },
  { name: 'noindex', run: STEPS.noindex },
  { name: 'forged origin', run: STEPS.origins },
  { name: 'enquiry to the inbox', run: STEPS.enquiry },
];

/** `deps` holds `fetch`, `sleep`, `log` and, locally, `resetLimits`. */
export async function runWebGate(config, deps, plan = PLAN) {
  const secrets = secretsOfWeb(config);
  const context = {
    config,
    api: createApi(config, deps),
    fetch: deps.fetch,
    sleep: deps.sleep,
    resetLimits: deps.resetLimits ?? (async () => {}),
    run: randomBytes(4).toString('hex'),
    pages: new Map(),
  };
  const result = { passed: 0, failed: 0 };
  for (const [index, step] of plan.entries()) {
    try {
      const detail = await step.run(context);
      result.passed += 1;
      deps.log(scrub(`PASS ${index + 1} ${step.name}: ${detail}`, secrets));
    } catch (error) {
      result.failed += 1;
      const reason =
        error instanceof GateError
          ? error.message
          : `${error?.name ?? 'Error'}: ${error?.message ?? ''}`;
      deps.log(scrub(`FAIL ${index + 1} ${step.name}: ${reason}`, secrets));
    }
  }
  deps.log(`web gate: ${result.passed} passed, ${result.failed} failed`);
  return result;
}

async function main(argv) {
  let config;
  try {
    config = await loadWebConfig({ argv, env: process.env });
  } catch (error) {
    console.error(`web-gate: ${error instanceof Error ? error.message : 'bad configuration'}`);
    return 2;
  }
  const result = await runWebGate(config, {
    fetch,
    sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
    log: (line) => console.log(line),
    ...(config.local && {
      resetLimits: async () =>
        void psql(
          config.slot,
          'delete from public.service_counters; delete from public.rate_limits;',
        ),
    }),
  });
  return result.failed === 0 ? 0 : 1;
}

if (
  process.argv[1] &&
  existsSync(process.argv[1]) &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  process.exit(await main(process.argv.slice(2)));
}
