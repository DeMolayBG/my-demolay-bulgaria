import { LOCALES, type Locale } from '@/domain/types/common';
import { STORAGE_KEYS } from '@/lib/storage';

export type { Locale };

/**
 * Supported UI / content languages. Bulgarian is the default for everyone who has not chosen a language
 * (owner, 2026-12-28); English is the fallback for a key missing in Bulgarian (the parity test keeps
 * that from happening).
 */
export const SUPPORTED_LOCALES = LOCALES;

export const DEFAULT_LOCALE: Locale =
  // Test builds only: the full-stack browser suite (playwright.supabase.config.ts) is written in English.
  import.meta.env.VITE_E2E_DEFAULT_LOCALE === 'en' ? 'en' : 'bg';
export const FALLBACK_LOCALE: Locale = 'en';

/** sessionStorage key for the chosen UI language (session-only, like all prototype state). */
export const LANGUAGE_STORAGE_KEY = STORAGE_KEYS.language;

/** Organisation time zone: all dates are displayed in Bulgarian local time. */
export const TIME_ZONE = 'Europe/Sofia';

/** BCP-47 tags used for Intl formatting per UI language. */
export const INTL_LOCALES: Record<Locale, string> = {
  en: 'en-GB',
  bg: 'bg-BG',
};

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

/** The other supported language (used for translation fallbacks). */
export function otherLocale(lang: Locale): Locale {
  return lang === 'en' ? 'bg' : 'en';
}
