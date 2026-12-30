#!/usr/bin/env node
/**
 * The draft gate of the website's content files (docs/milestones/M5.md, M5.4).
 *
 *   node scripts/check-web-content.mjs                  apps/web/content
 *   node scripts/check-web-content.mjs --dir <path>     another folder (tests)
 *
 * Fails when a page lacks a language or a file does not parse, when the two languages have different
 * sections, and when a figure or date has no source. With `WEB_ENV=production` it also fails on any
 * draft and on any source still `pending`, so unapproved text cannot go live.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { CONTENT_PAGES, parseContent, unsourcedFigures } from '../src/lib/content.ts';

const LANGS = ['bg', 'en'];
export const CONTENT_DIR = path.resolve(import.meta.dirname, '../content');

/** `errors` fail the check; `warnings` would fail it in production. */
export function checkWebContent(dir = CONTENT_DIR, { production = false } = {}) {
  const errors = [];
  const warnings = [];
  const notYet = production ? errors : warnings;
  const expected = new Set(['credits.md']);
  for (const page of CONTENT_PAGES) {
    const sections = [];
    for (const lang of LANGS) {
      const file = `${page}.${lang}.md`;
      expected.add(file);
      if (!existsSync(path.join(dir, file))) {
        errors.push(`${file}: missing`);
        continue;
      }
      let content;
      try {
        content = parseContent(readFileSync(path.join(dir, file), 'utf8'), file);
      } catch (error) {
        errors.push(error.message);
        continue;
      }
      sections.push(content.sections.map((s) => `${s.id}:${s.items.length}`).join(' '));
      const { missing, pending } = unsourcedFigures(content);
      for (const figure of missing) errors.push(`${file}: no source for ${figure}`);
      for (const figure of pending) notYet.push(`${file}: the source of ${figure} is pending`);
      if (content.status !== 'approved') notYet.push(`${file}: draft`);
    }
    if (sections.length === 2 && sections[0] !== sections[1])
      errors.push(`${page}: the two languages have different sections or items`);
  }
  for (const file of existsSync(dir) ? readdirSync(dir) : [])
    if (file.endsWith('.md') && !expected.has(file)) errors.push(`${file}: unknown file`);
  return { errors, warnings };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const at = process.argv.indexOf('--dir');
  const production = process.env.WEB_ENV === 'production';
  const { errors, warnings } = checkWebContent(at === -1 ? CONTENT_DIR : process.argv[at + 1], {
    production,
  });
  for (const warning of warnings) console.warn(`check-web-content: not for production: ${warning}`);
  for (const error of errors) console.error(`check-web-content: ${error}`);
  if (errors.length) process.exitCode = 1;
  else console.warn(`check-web-content: ok${production ? ' for production' : ''}`);
}
