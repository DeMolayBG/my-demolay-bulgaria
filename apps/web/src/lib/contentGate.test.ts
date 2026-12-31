// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '../..');
const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

/** A copy of the real content folder that a test may break. */
function copy(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'web-content-'));
  folders.push(dir);
  cpSync(path.join(root, 'content'), dir, { recursive: true });
  return dir;
}

function edit(dir: string, file: string, change: (text: string) => string) {
  const where = path.join(dir, file);
  writeFileSync(where, change(readFileSync(where, 'utf8')));
}

function approve(dir: string) {
  for (const file of readdirSync(dir).filter((f) => f !== 'credits.md'))
    edit(dir, file, (text) =>
      text
        .replace('status: draft', 'status: approved')
        .replaceAll('| pending', '| a report of the owner'),
    );
}

/** Puts the text back as it was before anyone approved it, whatever the real files say today. */
function unapprove(dir: string) {
  for (const file of readdirSync(dir).filter((f) => f !== 'credits.md'))
    edit(dir, file, (text) =>
      text
        .replace('status: approved', 'status: draft')
        .replace(/^( {2}- [^|\n]*\b500\b[^|\n]*\|).*$/m, '$1 pending'),
    );
  return dir;
}

function gate(dir: string, webEnv = 'development') {
  const result = spawnSync(
    process.execPath,
    [path.join(root, 'scripts/check-web-content.mjs'), '--dir', dir],
    { env: { ...process.env, WEB_ENV: webEnv }, encoding: 'utf8' },
  );
  return { ok: result.status === 0, output: result.stderr };
}

describe('the draft gate', () => {
  it('passes drafts outside production', () => {
    expect(gate(unapprove(copy())).ok).toBe(true);
    expect(gate(unapprove(copy()), 'staging').ok).toBe(true);
  });

  it('refuses drafts and pending sources in production', () => {
    const result = gate(unapprove(copy()), 'production');
    expect(result.ok).toBe(false);
    expect(result.output).toContain('home.bg.md: draft');
    expect(result.output).toContain('charity.en.md: the source of 500 is pending');
  });

  it('passes approved, sourced text in production', () => {
    const dir = copy();
    approve(dir);
    expect(gate(dir, 'production').ok).toBe(true);
  });

  it('refuses one remaining draft in production', () => {
    const dir = copy();
    approve(dir);
    edit(dir, 'parents.en.md', (text) => text.replace('status: approved', 'status: draft'));
    const result = gate(dir, 'production');
    expect(result.ok).toBe(false);
    expect(result.output).toContain('parents.en.md: draft');
  });

  it('refuses a missing language', () => {
    const dir = copy();
    rmSync(path.join(dir, 'about.en.md'));
    const result = gate(dir);
    expect(result.ok).toBe(false);
    expect(result.output).toContain('about.en.md: missing');
  });

  it('refuses a figure without a source', () => {
    const dir = copy();
    edit(dir, 'home.bg.md', (text) => `${text}\nОснована в 1999 г.\n`);
    const result = gate(dir);
    expect(result.ok).toBe(false);
    expect(result.output).toContain('home.bg.md: no source for 1999');
  });

  it('refuses languages with different sections', () => {
    const dir = copy();
    edit(dir, 'home.en.md', (text) => `${text}\n## Extra {#extra}\n`);
    expect(gate(dir).output).toContain('home: the two languages have different sections');
  });
});
