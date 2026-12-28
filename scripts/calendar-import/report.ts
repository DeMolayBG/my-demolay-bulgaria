import { chmodSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { csvCell } from '../../apps/member/src/domain/rules/csvRead.ts';
import { ImportAbort } from '../events-import/parse.ts';

/** The repository work tree (this file lives at scripts/calendar-import/report.ts). */
export const REPO_ROOT = path.resolve(import.meta.dirname, '../..');

function real(p: string): string {
  try {
    return realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}

/** Refuses a report directory inside the repository work tree (M2h.5 rule 9). */
export function assertOutsideRepo(dir: string, repoRoot = REPO_ROOT): string {
  const target = real(path.resolve(dir));
  const root = real(repoRoot);
  const rel = path.relative(root, target);
  if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) {
    throw new ImportAbort('The report directory must be outside the repository');
  }
  return target;
}

/** A CSV cell safe to open in a spreadsheet: a leading =, +, - or @ is prefixed with a quote. */
export function safeCell(value: string | number): string {
  const text = String(value);
  return csvCell(/^[=+\-@]/.test(text) ? `'${text}` : text);
}

export function toCsv(header: string[], rows: Array<Array<string | number>>): string {
  return [header, ...rows].map((r) => r.map(safeCell).join(',')).join('\n') + '\n';
}

/** Writes each report file with mode 0600. */
export function writeReport(dir: string, files: Record<string, string>): void {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(dir, name);
    writeFileSync(file, content, { mode: 0o600 });
    chmodSync(file, 0o600);
  }
}
