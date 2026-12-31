#!/usr/bin/env node
/**
 * Builds the website as production does and fails when the build holds something it must not
 * (docs/milestones/M5.md, M5.8): a service key, the fictional data of src/fixtures, an email address,
 * or a link to a file of the old site.
 *
 *   npm run check:bundle -w @demolay-bg/web
 *   node scripts/check-web-bundle.mjs --sanity   builds with the fixtures and must FIND them
 *                                                (proves the scan works)
 *
 * It writes to `.next`, so do not run it while a server of this folder is serving.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** What is served or shipped with the server. */
export const SCANNED = ['.next/static', '.next/server', 'content', 'public'];
const TEXT_FILE = /\.(js|mjs|cjs|css|html|json|md|txt|xml|svg|rsc|body|meta|map)$/;

/** Texts that only src/fixtures holds; a test keeps every fixture file covered by one. */
export const FIXTURE_NEEDLES = [
  'demo-sofia',
  'demo-news-',
  'Demo Chapter',
  'Демо обител',
  'Demo installation of officers',
  'Demo national gathering',
];

const SECRET_KEY = /sb_secret_[A-Za-z0-9_-]{8,}/;
const JWT = /eyJ[A-Za-z0-9_-]{4,}\.eyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]*/g;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
/** Domains reserved for examples (RFC 2606): the form's placeholder text uses them. */
const EXAMPLE_DOMAIN = /@(?:[A-Za-z0-9-]+\.)*(?:example\.(?:com|org|net)|invalid|test)$/i;
/** WordPress folders, or any file on demolay.bg: the old site's files are never linked. */
const OLD_SITE =
  /\/wp-(?:content|includes|json|admin)\/|demolay\.bg\/[^\s"'<>)]*\.(?:pdf|jpe?g|png|gif|webp|svg|docx?|xlsx?|zip|mp4|php)\b/i;

function isServiceRoleJwt(token) {
  try {
    const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    return claims?.role === 'service_role';
  } catch {
    return false;
  }
}

/** Server source maps carry the comments of libraries, with their authors' addresses; none is served. */
const isServerMap = (file) => file.startsWith('.next/server') && file.endsWith('.map');

/** `{ file, problem }` for everything wrong in `{ file, text }` records. Never quotes a secret. */
export function scan(files) {
  return files.flatMap(({ file, text }) => {
    const problems = [];
    if (SECRET_KEY.test(text)) problems.push('a secret key');
    if ((text.match(JWT) ?? []).some(isServiceRoleJwt)) problems.push('a service-role key');
    for (const needle of FIXTURE_NEEDLES) {
      if (text.includes(needle)) problems.push(`fixture text "${needle}"`);
    }
    if (!isServerMap(file)) {
      const addresses = (text.match(EMAIL) ?? []).filter((a) => !EXAMPLE_DOMAIN.test(a));
      // A file name such as logo@2x.png looks like an address.
      if (addresses.some((a) => !TEXT_FILE.test(a) && !/\.(png|jpe?g|webp|woff2?)$/i.test(a))) {
        problems.push('an email address');
      }
    }
    if (OLD_SITE.test(text)) problems.push('a link to a file of the old site');
    return problems.map((problem) => ({ file, problem }));
  });
}

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

/** A key that says it is the service key, so that a build that copied it anywhere would be caught. */
const canary = [{ alg: 'none' }, { role: 'service_role' }, 'canary']
  .map((part) => Buffer.from(JSON.stringify(part)).toString('base64url'))
  .join('.');

function main(argv) {
  const sanity = argv.includes('--sanity');
  rmSync(path.join(root, '.next'), { recursive: true, force: true });
  // `next build` directly: `npm run build` refuses draft text in production, which this scan is not
  // about. The dummy addresses are never called.
  const build = spawnSync('npx', ['next', 'build'], {
    cwd: root,
    stdio: ['ignore', 'ignore', 'inherit'],
    env: {
      ...process.env,
      WEB_ENV: sanity ? 'development' : 'production',
      WEB_DATA: 'supabase',
      SUPABASE_URL: 'https://bundle-check.invalid',
      SUPABASE_PUBLISHABLE_KEY: 'bundle-check',
      SUPABASE_SERVICE_ROLE_KEY: canary,
      NEXT_PUBLIC_SITE_URL: 'https://bundle-check.invalid',
      NEXT_PUBLIC_ENQUIRY_URL: 'https://bundle-check.invalid/functions/v1/enquiry-submit',
      NEXT_TELEMETRY_DISABLED: '1',
    },
  });
  if (build.status !== 0) {
    console.error('check:bundle: the website did not build');
    return 1;
  }

  const files = SCANNED.filter((dir) => existsSync(path.join(root, dir)))
    .flatMap((dir) => walk(path.join(root, dir)))
    .filter((file) => TEXT_FILE.test(file))
    .map((file) => ({ file: path.relative(root, file), text: readFileSync(file, 'utf8') }));
  const found = scan(files);

  const label = sanity ? 'development build (sanity)' : 'production build';
  if (found.length === 0) {
    console.log(
      `check:bundle: ${label} of the website, ${files.length} files: no service key, fixture text, email address or old-site file`,
    );
  } else {
    console.log(`check:bundle: ${label} of the website holds:`);
    for (const { file, problem } of found) console.log(`  ${problem}  in  ${file}`);
  }
  const foundFixtures = found.some(({ problem }) => problem.startsWith('fixture text'));
  return (sanity ? foundFixtures : found.length === 0) ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main(process.argv.slice(2)));
}
