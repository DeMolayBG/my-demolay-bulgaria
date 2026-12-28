import type { TFunction } from 'i18next';

import { APP_ROUTES } from '@/app/routes';

/** Named actions that are not routes (SQL: app.usage_features). */
const ACTION_KEYS = ['calendar', 'resourceDownload', 'resourceSubmit', 'parentPost'] as const;

const TITLE_BY_ROUTE = new Map(APP_ROUTES.map((route) => [route.id as string, route.titleKey]));

/** The translated name of a feature code: a page's title, a named action, or the code itself. */
export function featureLabel(key: string | null, t: TFunction): string {
  if (!key) return t('adminUsage.unknown');
  if ((ACTION_KEYS as readonly string[]).includes(key)) return t(`adminUsage.actions.${key}`);
  const titleKey = TITLE_BY_ROUTE.get(key);
  return titleKey ? t(titleKey) : key;
}

/** A country's name in the reader's language, from its ISO code. */
export function countryLabel(code: string | null, locale: string, t: TFunction): string {
  if (!code) return t('adminUsage.unknown');
  try {
    return new Intl.DisplayNames([locale], { type: 'region' }).of(code) ?? code;
  } catch {
    return code;
  }
}
