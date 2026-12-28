#!/usr/bin/env node
// Builds the self-hosted geo database of the usage analytics (M2g.7) and, with --upload, stores it in the
// private Storage bucket `geo` and records its attribution. Run by a system administrator, monthly is enough.
//
//   node scripts/build-geo-db.mjs <dbip-city-lite-YYYY-MM.csv[.gz]> [--version YYYY-MM] [--out geo.bin]
//                                 [--all-cities] [--upload]
//
// Input: the DB-IP "IP to City Lite" CSV (https://db-ip.com/db/download/ip-to-city-lite), licensed under
// CC BY 4.0, downloaded by the administrator. Nothing is downloaded by this script, the app or the function,
// and no geolocation API is called. Cities are kept for European countries (continent EU) only; elsewhere
// the country is enough, which keeps the file small enough for an edge function's memory.
//
// --upload needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the environment (never on the command line)
// and talks only to that project: it creates the private bucket `geo` if missing, uploads `geo.bin` and calls
// service_usage_geo_attribution_set.
import { createReadStream, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { createGunzip } from 'node:zlib';

import { encodeGeo, GEO_BUCKET, GEO_OBJECT } from '../supabase/functions/_shared/core/geo.ts';
import { parseIp } from '../supabase/functions/_shared/core/ip.ts';

export const SOURCE = 'IP geolocation by DB-IP (https://db-ip.com), CC BY 4.0';
const LICENCE =
  'The DB-IP Lite databases are licensed under the Creative Commons Attribution 4.0 International License ' +
  '(https://creativecommons.org/licenses/by/4.0/). The attribution is shown under the usage map.';

function die(message) {
  console.error(`build-geo-db: ${message}`);
  process.exit(1);
}

function parseArgs(argv) {
  const options = { input: null, version: null, out: 'geo.bin', allCities: false, upload: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--version') options.version = argv[++i] ?? '';
    else if (arg === '--out') options.out = argv[++i] ?? '';
    else if (arg === '--all-cities') options.allCities = true;
    else if (arg === '--upload') options.upload = true;
    else if (arg.startsWith('--')) die(`unknown option ${arg}`);
    else if (options.input === null) options.input = arg;
    else die('only one input file');
  }
  if (!options.input)
    die(
      'usage: build-geo-db.mjs <dbip-city-lite.csv[.gz]> [--version YYYY-MM] [--out geo.bin] [--upload]',
    );
  options.version ??= /(\d{4}-\d{2})/.exec(path.basename(options.input))?.[1] ?? null;
  if (!options.version || !/^\d{4}-\d{2}$/.test(options.version))
    die('--version YYYY-MM is needed');
  if (!options.out) die('--out needs a file name');
  return options;
}

/** One CSV line: fields may be quoted, with "" for a quote. */
export function csvFields(line) {
  const out = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      out.push(field);
      field = '';
    } else field += c;
  }
  out.push(field);
  return out;
}

async function read(options) {
  const stream = createReadStream(options.input);
  const input = options.input.endsWith('.gz') ? stream.pipe(createGunzip()) : stream;
  const lines = createInterface({ input, crlfDelay: Infinity });
  const locations = [];
  const index = new Map();
  const v4 = [];
  const v6 = [];
  let rows = 0;
  for await (const line of lines) {
    if (line.trim() === '') continue;
    const [start, end, continent, country, region, city, lat, lon] = csvFields(line);
    const from = parseIp(start);
    const to = parseIp(end);
    if (!from || !to || from.length !== to.length) die(`line ${rows + 1}: not an address range`);
    if (!/^[A-Z]{2}$/.test(country ?? '')) die(`line ${rows + 1}: no country code`);
    const detailed = options.allCities || continent === 'EU';
    const location = detailed
      ? [country, region ?? '', city ?? '', Number(lat), Number(lon)]
      : [country, '', '', null, null];
    const key = JSON.stringify(location);
    let at = index.get(key);
    if (at === undefined) {
      at = locations.length;
      locations.push(location);
      index.set(key, at);
    }
    (from.length === 4 ? v4 : v6).push({ start: from, end: to, location: at });
    rows += 1;
  }
  if (rows === 0) die('the file holds no rows');
  return { rows, source: { source: SOURCE, version: options.version, locations, v4, v6 } };
}

async function upload(bytes, version) {
  const url = process.env.SUPABASE_URL?.replace(/\/$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) die('--upload needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY');
  const headers = { apikey: key, authorization: `Bearer ${key}` };
  const bucket = await fetch(`${url}/storage/v1/bucket`, {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify({ id: GEO_BUCKET, name: GEO_BUCKET, public: false }),
  });
  // 409 or 400 "already exists" is fine: the bucket was made by an earlier run.
  if (!bucket.ok && ![400, 409].includes(bucket.status))
    die(`bucket not created (${bucket.status})`);
  const stored = await fetch(`${url}/storage/v1/object/${GEO_BUCKET}/${GEO_OBJECT}`, {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/octet-stream', 'x-upsert': 'true' },
    body: bytes,
  });
  if (!stored.ok) die(`upload failed (${stored.status})`);
  const recorded = await fetch(`${url}/rest/v1/rpc/service_usage_geo_attribution_set`, {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify({ p_source: SOURCE, p_version: version }),
  });
  if (!recorded.ok) die(`attribution not recorded (${recorded.status})`);
}

const options = parseArgs(process.argv.slice(2));
const { rows, source } = await read(options);
const bytes = encodeGeo(source);
writeFileSync(options.out, bytes);
console.log(
  `build-geo-db: ${rows} rows, ${source.locations.length} places, ${bytes.length} bytes -> ${options.out}`,
);
console.log(`build-geo-db: attribution: ${SOURCE} (${options.version})`);
console.log(`build-geo-db: licence: ${LICENCE}`);
if (options.upload) {
  await upload(bytes, options.version);
  console.log(
    `build-geo-db: stored in ${GEO_BUCKET}/${GEO_OBJECT}; functions load it within ten minutes`,
  );
}
