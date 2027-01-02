/**
 * The first-screen size budget that `check-bundle.mjs` applies to the supabase build, kept apart so a
 * unit test can exercise it (src/test/bundleBudget.test.ts). Pure functions; the caller reads files.
 *
 * "First screen" is what a phone downloads before it can show the sign-in page or home: the entry
 * script, every <link rel="modulepreload"> in index.html (vite.config.ts preloads the Supabase adapter
 * and the sign-in and home pages too) and everything those chunks import statically. Lazy routes,
 * English strings, the PDF reader and Sentry are not in it. Budgets and their reasons: docs/DECISIONS.md
 * (2027-01-02, member app load budgets).
 */

/** gzip bytes of first-screen JavaScript. Measured 594 kB on 2027-01-02 (685 kB before that work). */
export const FIRST_SCREEN_JS_GZIP_BUDGET = 640 * 1024;

/** gzip bytes of the stylesheet(s) index.html links. Measured 23 kB on 2027-01-02. */
export const FIRST_SCREEN_CSS_GZIP_BUDGET = 30 * 1024;

/**
 * A string only the English translations contain (en.json's app.description). English is loaded on
 * demand (src/i18n/index.ts); if it shows up in the first screen, both languages are shipping again.
 */
export const ENGLISH_ONLY_MARKER = 'Member Portal for DeMolay Bulgaria';

/** Asset file names (under assets/) that index.html loads: scripts, modulepreloads and stylesheets. */
export function htmlAssets(html) {
  return [...html.matchAll(/(?:src|href)="\/assets\/([^"]+\.(?:js|css))"/g)].map((m) => m[1]);
}

/** Relative chunk files a chunk imports statically (`import"./x.js"`, `from"./x.js"`). */
export function staticImports(code) {
  return [...code.matchAll(/(?:from|import)\s*["'`]\.\/([^"'`]+\.js)["'`]/g)].map((m) => m[1]);
}

/**
 * The first-screen file set: index.html's assets plus every chunk reachable from them by static
 * imports. `read(file)` returns a chunk's code (or null when it does not exist).
 */
export function firstScreenFiles(html, read) {
  const files = new Set(htmlAssets(html));
  const queue = [...files].filter((file) => file.endsWith('.js'));
  while (queue.length > 0) {
    const code = read(queue.pop());
    if (code === null) continue;
    for (const file of staticImports(code)) {
      if (!files.has(file)) {
        files.add(file);
        queue.push(file);
      }
    }
  }
  return [...files];
}

/**
 * Checks the measured sizes against the budgets. `sizes` is [{ file, gzip, text }] for the first-screen
 * files. Returns the problems (empty when within budget) and the totals for the log line.
 */
export function checkBudget(sizes) {
  let js = 0;
  let css = 0;
  const problems = [];
  for (const { file, gzip, text } of sizes) {
    if (file.endsWith('.css')) css += gzip;
    else js += gzip;
    if (file.endsWith('.js') && text.includes(ENGLISH_ONLY_MARKER)) {
      problems.push(`English strings are in the first screen (${file}); load them on demand`);
    }
  }
  const kb = (bytes) => `${(bytes / 1024).toFixed(1)} kB`;
  if (js > FIRST_SCREEN_JS_GZIP_BUDGET) {
    problems.push(
      `first-screen JavaScript is ${kb(js)} gzip, over the ${kb(FIRST_SCREEN_JS_GZIP_BUDGET)} budget`,
    );
  }
  if (css > FIRST_SCREEN_CSS_GZIP_BUDGET) {
    problems.push(
      `first-screen CSS is ${kb(css)} gzip, over the ${kb(FIRST_SCREEN_CSS_GZIP_BUDGET)} budget`,
    );
  }
  return { problems, js, css, summary: `JS ${kb(js)} gzip, CSS ${kb(css)} gzip` };
}
