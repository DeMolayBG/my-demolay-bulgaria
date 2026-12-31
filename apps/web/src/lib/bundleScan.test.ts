// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { FIXTURE_NEEDLES, scan } from '../../scripts/check-web-bundle.mjs';

const problems = (text: string, file = '.next/static/chunks/a.js') =>
  scan([{ file, text }]).map((hit) => hit.problem);

const jwt = (role: string) =>
  [{ alg: 'HS256' }, { role }, 'sig']
    .map((part) => Buffer.from(JSON.stringify(part)).toString('base64url'))
    .join('.');

describe('the bundle scan of the website', () => {
  it('passes what a clean build holds', () => {
    expect(
      problems(`key.startsWith("sb_secret_"); "name@example.com" "${jwt('anon')}" logo@2x.png`),
    ).toEqual([]);
  });

  it('finds a service key in either form', () => {
    expect(problems(`k="sb_secret_${'a'.repeat(20)}"`)).toEqual(['a secret key']);
    expect(problems(`k="${jwt('service_role')}"`)).toEqual(['a service-role key']);
  });

  it('finds an email address, except in a server source map', () => {
    const text = 'write to someone@demolay.bg';
    expect(problems(text)).toEqual(['an email address']);
    expect(problems(text, '.next/server/chunks/a.js.map')).toEqual([]);
  });

  it('finds a link to a file of the old site', () => {
    for (const link of [
      'https://demolay.bg/wp-content/uploads/a.jpg',
      'https://www.demolay.bg/files/statute.pdf',
      '/wp-includes/x.js',
    ]) {
      expect(problems(link), link).toEqual(['a link to a file of the old site']);
    }
    expect(problems('https://demolay.bg/bg/about')).toEqual([]);
  });

  it('knows a text of every fixture file', () => {
    for (const name of ['chapters', 'posts', 'events']) {
      const text = readFileSync(path.join(import.meta.dirname, `../fixtures/${name}.ts`), 'utf8');
      expect(
        FIXTURE_NEEDLES.some((needle) => text.includes(needle)),
        name,
      ).toBe(true);
    }
  });
});
