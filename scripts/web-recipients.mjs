#!/usr/bin/env node
// Who receives the website's enquiries (M5.8, `npm run web:recipients`): by role and chapter, as
// counts, never names. It only reads.
//
//   DM_SLOT=9 npm run web:recipients -- --local
//   RECIPIENTS_DB_URL='postgresql://...' npm run web:recipients      (or PRODUCTION_DB_URL)
//
// Exits 1 when nobody nationally (the Executive Officer or the National Secretary) receives them,
// which is what going live needs. A chapter without a Chairman is listed, and does not fail.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

import { parseSlot, psql } from './lib/stack.mjs';

/** One row per line: role|chapter|count. An "account" is an active member with a sign-in. */
export const SQL = `
begin transaction read only;
with targets as (
  select null::uuid as id, '' as name
  union all
  select c.id, c.name_en from public.chapters c where c.status = 'active' and c.kind = 'chapter'
),
told as (
  select distinct t.id, t.name, ra.role::text as role, u.uid
    from targets t
   cross join lateral unnest(internal.enquiry_recipients(t.id)) as u (uid)
    join auth.users a on a.id = u.uid
   cross join lateral internal.effective_grants_for(u.uid, internal.now()) g
    join public.role_assignments ra on g.source = 'role' and ra.id = g.source_id
   where g.permission = 'enquiry.manage'
     and internal.scope_covers(g.scope_level, g.chapter_ids, u.uid, internal.enquiry_target(t.id))
),
wanted as (
  select r.role, t.id, t.name from targets t, (values ('exec_director'), ('nat_sec')) as r (role) where t.id is null
  union all
  select 'ch_chairman', t.id, t.name from targets t where t.id is not null
)
select w.role, w.name, count(told.uid)
  from wanted w
  left join told on told.role = w.role and told.id is not distinct from w.id
 group by w.role, w.name
 order by w.name, w.role;
rollback;
`;

const ROLE_NAMES = {
  exec_director: 'Executive Officer',
  nat_sec: 'National Secretary',
  ch_chairman: 'Chairman',
};

export function parseRows(text) {
  return String(text)
    .split('\n')
    .map((line) => line.split('|'))
    .filter((parts) => parts.length === 3 && parts[0] in ROLE_NAMES)
    .map(([role, chapter, count]) => ({ role, chapter, count: Number(count) }));
}

/** The printed lines and whether going live has its national recipient. */
export function report(rows) {
  const lines = rows.map(
    ({ role, chapter, count }) =>
      `${count > 0 ? 'OK     ' : 'MISSING'}  ${ROLE_NAMES[role]}${chapter ? `, ${chapter}` : ''}: ${count} account(s)`,
  );
  const national = rows.some((row) => row.role !== 'ch_chairman' && row.count > 0);
  lines.push(
    national
      ? 'web recipients: a national recipient receives enquiries'
      : 'web recipients: FAIL, no national recipient receives enquiries',
  );
  return { lines, ok: national };
}

/** The password goes to psql in the environment, never on its command line. */
export function connection(address) {
  const url = new URL(address);
  if (!/^postgres(ql)?:$/.test(url.protocol)) throw new Error('not a postgresql:// address');
  const password = decodeURIComponent(url.password);
  url.password = '';
  return { url: url.toString(), password };
}

function query(argv, env) {
  if (argv.includes('--local')) return psql(parseSlot(env.DM_SLOT), SQL);
  const address = env.RECIPIENTS_DB_URL || env.PRODUCTION_DB_URL;
  if (!address) throw new Error('set RECIPIENTS_DB_URL or PRODUCTION_DB_URL (or use --local)');
  const { url, password } = connection(address);
  return execFileSync('psql', ['-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-d', url], {
    input: SQL,
    encoding: 'utf8',
    env: { ...env, ...(password && { PGPASSWORD: password }) },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

function main(argv) {
  let text;
  try {
    text = query(argv, process.env);
  } catch (error) {
    // The first line of psql's own message: never the address.
    const detail = String(error?.stderr || error?.message || '').split('\n')[0];
    console.error(`web recipients: could not read the database. ${detail}`);
    return 2;
  }
  const { lines, ok } = report(parseRows(text));
  for (const line of lines) console.log(line);
  return ok ? 0 : 1;
}

if (
  process.argv[1] &&
  existsSync(process.argv[1]) &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  process.exit(main(process.argv.slice(2)));
}
