import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

import { sessionStore } from '@/lib/storage';

import {
  DEFAULT_LOCALE,
  FALLBACK_LOCALE,
  LANGUAGE_STORAGE_KEY,
  SUPPORTED_LOCALES,
  isLocale,
  type Locale,
} from './config';
import bg from './bundles/bg';
import type { TranslationTree } from './tree';
import { installZodErrorMap } from './validation';

/**
 * i18next singleton.
 *  - Bulgarian on first visit regardless of browser language (owner, 2026-12-28); the choice persists in
 *    sessionStorage and the person's choice always wins.
 *  - Switching language never remounts the app: react-i18next re-renders subscribers in place.
 *  - <html lang> follows the active language (so Bulgarian typography / screen readers apply).
 *  - One language per chunk (bundles/*.ts): Bulgarian ships with the first screen, English loads when it
 *    is the stored choice (before the first render) or, otherwise, in the background once the page has
 *    loaded, so screens that show both languages (getFixedT, localizedLabel) have it. Components
 *    re-render when it arrives (bindI18nStore). Switch languages with setLanguage / useLocale, which
 *    load the bundle first.
 */

export function readStoredLanguage(): Locale {
  const stored = sessionStore.get(LANGUAGE_STORAGE_KEY);
  return isLocale(stored) ? stored : DEFAULT_LOCALE;
}

function applyDocumentLanguage(lang: Locale): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.lang = lang;
  root.dir = 'ltr';
  const description = document.querySelector('meta[name="description"]');
  if (description) description.setAttribute('content', i18n.t('app.description'));
}

const BUNDLES: Record<Exclude<Locale, 'bg'>, () => Promise<{ default: TranslationTree }>> = {
  en: () => import('./bundles/en'),
};

const loading = new Map<Locale, Promise<void>>();

/** Loads a language's strings once (a no-op when they are already there). */
export function loadLanguage(lang: Locale): Promise<void> {
  if (lang === 'bg' || i18n.hasResourceBundle(lang, 'translation')) return Promise.resolve();
  let pending = loading.get(lang);
  if (!pending) {
    pending = BUNDLES[lang]().then(
      (bundle) => {
        i18n.addResourceBundle(lang, 'translation', bundle.default, true, true);
      },
      (error: unknown) => {
        // A failed download (offline, a new deployment) may be retried by the next call.
        loading.delete(lang);
        throw error;
      },
    );
    loading.set(lang, pending);
  }
  return pending;
}

const initialLanguage = readStoredLanguage();

// Once per i18next instance: a second evaluation of this module (tests that reset the module registry
// share the same i18next) must not replace the store and drop a language that was loaded since.
if (!i18n.isInitialized) {
  void i18n.use(initReactI18next).init({
    resources: {
      bg: { translation: bg },
    },
    // English is added by loadLanguage; init must not try to load it (there is no backend).
    partialBundledLanguages: true,
    lng: initialLanguage,
    // English falls back to Bulgarian while its chunk is still loading (or failed): Bulgarian text
    // rather than raw keys. Bulgarian falls back to English (the parity test keeps that from happening).
    fallbackLng: { en: ['bg'], default: [FALLBACK_LOCALE] },
    supportedLngs: [...SUPPORTED_LOCALES],
    load: 'languageOnly',
    initAsync: false,
    returnNull: false,
    interpolation: { escapeValue: false },
    // Re-render translated components when the second language arrives (getFixedT on bilingual screens).
    react: { useSuspense: false, bindI18nStore: 'added' },
  });
}

if (initialLanguage !== 'bg') {
  try {
    await loadLanguage(initialLanguage);
    // i18next resolved the language before the strings were there; resolve it again.
    await i18n.changeLanguage(initialLanguage);
  } catch {
    // Offline or a stale deployment: start in Bulgarian rather than a blank page.
    await i18n.changeLanguage('bg');
  }
}

installZodErrorMap();
applyDocumentLanguage(getLanguage());

i18n.on('languageChanged', (lng) => {
  if (!isLocale(lng)) return;
  sessionStore.set(LANGUAGE_STORAGE_KEY, lng);
  applyDocumentLanguage(lng);
});

/** Active UI language. */
export function getLanguage(): Locale {
  const lng = i18n.resolvedLanguage ?? i18n.language;
  return isLocale(lng) ? lng : DEFAULT_LOCALE;
}

/** Switches the UI language (loads its strings first; persists for the session, updates <html lang>). */
export async function setLanguage(lang: Locale): Promise<void> {
  await loadLanguage(lang);
  await i18n.changeLanguage(lang);
}

const OTHER_LANGUAGE_DELAY_MS = 4000;

/** Loads the other language once the first screen is done (see the header). */
function loadOtherLanguageLater(): void {
  if (typeof window === 'undefined' || import.meta.env.MODE === 'test') return;
  // A few seconds after `load`, so it never competes with the first page's own chunks and images.
  const start = () => {
    window.setTimeout(() => {
      const load = () => {
        for (const lang of SUPPORTED_LOCALES) void loadLanguage(lang).catch(() => undefined);
      };
      if ('requestIdleCallback' in window) window.requestIdleCallback(load);
      else load();
    }, OTHER_LANGUAGE_DELAY_MS);
  };
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true });
}

loadOtherLanguageLater();

export { i18n };
export default i18n;
