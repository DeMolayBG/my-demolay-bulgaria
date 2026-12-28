import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { decodeGeo } from '../functions/_shared/core/geo.ts';

const root = path.resolve(import.meta.dirname, '../..');
const script = path.join(root, 'scripts/build-geo-db.mjs');

/** DB-IP's column order, fictional places in the documentation ranges only. */
const CSV = [
  '192.0.2.0,192.0.2.255,EU,BG,"Fictional Province","Testgrad",42.6977,23.3219',
  '198.51.100.0,198.51.100.255,NA,US,"Imaginary State","Nowhere, Town",40.1,-75.2',
  '2001:db8::,2001:db8:0:ffff:ffff:ffff:ffff:ffff,EU,DE,"","Beispielstadt",52.52,13.405',
].join('\n');

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'dm-geo-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const run = (args: string[], env: Record<string, string> = {}) =>
  spawnSync(process.execPath, [script, ...args], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH ?? '', ...env },
  });

describe('build-geo-db.mjs', () => {
  it('turns the CSV into a file the functions read, with cities in Europe only', () => {
    const input = path.join(dir, 'dbip-city-lite-2026-12.csv.gz');
    writeFileSync(input, gzipSync(CSV));
    const out = path.join(dir, 'geo.bin');
    const result = run([input, '--out', out]);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain('CC BY 4.0');
    const database = decodeGeo(readFileSync(out));
    expect(database.version).toBe('2026-12');
    expect(database.lookup('192.0.2.9')).toMatchObject({
      country_code: 'BG',
      city: 'Testgrad',
      lat: 42.7,
    });
    expect(database.lookup('198.51.100.9')).toEqual({
      country_code: 'US',
      region: null,
      city: null,
      lat: null,
      lon: null,
    });
    expect(database.lookup('2001:db8::1')?.city).toBe('Beispielstadt');
  });

  it('keeps every city with --all-cities and reads quoted commas', () => {
    const input = path.join(dir, 'cities.csv');
    writeFileSync(input, CSV);
    const out = path.join(dir, 'geo.bin');
    expect(run([input, '--version', '2026-11', '--out', out, '--all-cities']).status).toBe(0);
    expect(decodeGeo(readFileSync(out)).lookup('198.51.100.9')?.city).toBe('Nowhere, Town');
  });

  it('refuses a file that is not the CSV, a missing version and an upload without the project keys', () => {
    const bad = path.join(dir, 'x-2026-12.csv');
    writeFileSync(bad, 'hello,world\n');
    expect(run([bad, '--out', path.join(dir, 'a.bin')]).status).toBe(1);
    const noVersion = path.join(dir, 'cities.csv');
    writeFileSync(noVersion, CSV);
    expect(run([noVersion]).stderr).toContain('--version');
    const upload = run([
      noVersion,
      '--version',
      '2026-12',
      '--out',
      path.join(dir, 'b.bin'),
      '--upload',
    ]);
    expect(upload.status).toBe(1);
    expect(upload.stderr).toContain('SUPABASE_URL');
  });
});
