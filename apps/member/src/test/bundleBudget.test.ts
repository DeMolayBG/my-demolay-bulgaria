import { describe, expect, it } from 'vitest';

// Plain JavaScript (scripts/ runs under node without a build step).
// @ts-expect-error TS7016: no declaration file for a .mjs script
import * as budget from '../../scripts/bundleBudget.mjs';

interface Size {
  file: string;
  gzip: number;
  text: string;
}
const { firstScreenFiles, checkBudget, ENGLISH_ONLY_MARKER, FIRST_SCREEN_JS_GZIP_BUDGET } =
  budget as {
    firstScreenFiles: (html: string, read: (file: string) => string | null) => string[];
    checkBudget: (sizes: Size[]) => { problems: string[]; js: number; css: number };
    ENGLISH_ONLY_MARKER: string;
    FIRST_SCREEN_JS_GZIP_BUDGET: number;
  };

describe('the first-screen budget', () => {
  const html = `<script type="module" crossorigin src="/assets/index-a.js"></script>
    <link rel="modulepreload" crossorigin href="/assets/react-b.js">
    <link rel="stylesheet" crossorigin href="/assets/index-c.css">`;
  const chunks: Record<string, string> = {
    'index-a.js':
      'import{a}from"./shared-d.js";import"./side-e.js";const l=()=>import(`./Lazy-f.js`);',
    'react-b.js': 'export const r=1;',
    'shared-d.js': 'import{x}from"./deep-g.js";export const a=1;',
    'side-e.js': '',
    'deep-g.js': '',
    'Lazy-f.js': 'never on the first screen',
  };

  it('follows static imports from index.html but not lazy ones', () => {
    const files = firstScreenFiles(html, (file) => chunks[file] ?? null);
    expect(files.sort()).toEqual(
      ['deep-g.js', 'index-a.js', 'index-c.css', 'react-b.js', 'shared-d.js', 'side-e.js'].sort(),
    );
  });

  it('passes within budget and fails over it', () => {
    const ok = checkBudget([{ file: 'index-a.js', gzip: 1000, text: '' }]);
    expect(ok.problems).toEqual([]);
    const over = checkBudget([
      { file: 'index-a.js', gzip: FIRST_SCREEN_JS_GZIP_BUDGET, text: '' },
      { file: 'react-b.js', gzip: 1, text: '' },
    ]);
    expect(over.problems).toHaveLength(1);
    expect(over.problems[0]).toMatch(/first-screen JavaScript/);
  });

  it('fails when the English strings are in the first screen', () => {
    const result = checkBudget([
      { file: 'members-x.js', gzip: 10, text: `app:{description:\`${ENGLISH_ONLY_MARKER} …\`}` },
    ]);
    expect(result.problems[0]).toMatch(/English strings/);
  });
});
