import type { Locale, LocalizedText } from '@/domain';

import { formatDate, formatDateTime } from './format';
import { i18n } from './index';

/**
 * Texts in both languages for params that data layers put into notifications and audit summaries.
 * The mock and the Supabase adapter share them, so both read the same.
 *
 * They read the strings i18next holds. English is a separate chunk (src/i18n/index.ts): the mock loads
 * it before it starts (data/registry.ts). In the Supabase build, data fetched before English arrives
 * gets the Bulgarian text on its English side; those queries are refetched when English arrives
 * (refetchLabelsWhenEnglishArrives in src/app/queryClient.ts).
 */

function lookup(lang: Locale, key: string): string | null {
  const value: unknown = i18n.getResource(lang, 'translation', key);
  return typeof value === 'string' ? value : null;
}

/** The label behind an i18n key in both languages (the key itself when missing). */
export function localizedLabel(key: string): LocalizedText {
  const bg = lookup('bg', key);
  const en = lookup('en', key);
  return { en: en ?? bg ?? key, bg: bg ?? key };
}

/** A date in both languages ("15 October 2026" / „15 октомври 2026 г.“). */
export function dateText(iso: string): LocalizedText {
  return { en: formatDate(iso, 'en', 'long'), bg: formatDate(iso, 'bg', 'long') };
}

/** A date and time in both languages. */
export function dateTimeText(iso: string): LocalizedText {
  return { en: formatDateTime(iso, 'en'), bg: formatDateTime(iso, 'bg') };
}
