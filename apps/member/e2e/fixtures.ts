import { test as base } from '@playwright/test';

export * from '@playwright/test';

/**
 * Bulgarian is the app's default language (owner, 2026-12-28); these specs are written in English. Every
 * page of the test context starts in English, as if the person had chosen it, unless the tab has already
 * chosen a language (a spec that switches to Bulgarian and reloads keeps Bulgarian).
 * `e2e/language-default.spec.ts` uses the raw Playwright test to check the real default.
 */
export const ENGLISH_INIT_SCRIPT = () => {
  try {
    if (!window.sessionStorage.getItem('mdb.lang')) window.sessionStorage.setItem('mdb.lang', 'en');
  } catch {
    /* storage unavailable: the page starts in Bulgarian */
  }
};

export const test = base.extend({
  context: async ({ context }, use) => {
    await context.addInitScript(ENGLISH_INIT_SCRIPT);
    await use(context);
  },
});
