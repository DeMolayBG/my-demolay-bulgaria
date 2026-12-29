import { toCsv } from '@/domain/rules/csvWrite';
import type { CampaignRow } from '@/domain/types/donations';
import { type Locale } from '@/i18n/public';

export const BOM = '\uFEFF';

/** The column keys of the campaign CSV, in order (their headers are `donate.campaigns.csv.<key>`). */
export const CAMPAIGN_CSV_COLUMNS = [
  'name',
  'email',
  'chapter',
  'memberType',
  'firstOn',
  'lastOn',
  'totalEur',
  'count',
  'monthly',
  'consentAt',
  'consentVersion',
] as const;

/**
 * The CSV of the campaign list (formula-safe by `toCsv`): translated headers, names in the reader's language, amounts in
 * euros with a dot, dates as YYYY-MM-DD.
 */
export function campaignCsv(
  rows: readonly CampaignRow[],
  lang: Locale,
  header: (key: (typeof CAMPAIGN_CSV_COLUMNS)[number]) => string,
  yesNo: (value: boolean) => string,
): string {
  return toCsv([
    CAMPAIGN_CSV_COLUMNS.map(header),
    ...rows.map((r) => [
      r.name[lang],
      r.email ?? '',
      r.chapterName[lang],
      r.memberType,
      r.firstOn ?? '',
      r.lastOn ?? '',
      (r.totalCents / 100).toFixed(2),
      String(r.count),
      yesNo(r.monthlyActive),
      r.consentAt.slice(0, 10),
      r.consentVersion,
    ]),
  ]);
}
