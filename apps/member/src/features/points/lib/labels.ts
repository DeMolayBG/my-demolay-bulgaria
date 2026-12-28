import type { TFunction } from 'i18next';

import type {
  LocalizedText,
  PointsCategory,
  PointsCategoryCode,
  PointsSource,
  PointsVoteCapacity,
} from '@/domain';

/** The office label of a capacity ("Главен Съветник"); never the officer's name. */
export function capacityLabel(t: TFunction, capacity: PointsVoteCapacity): string {
  return t(`points.capacities.${capacity}`);
}

export function sourceLabel(t: TFunction, source: PointsSource): string {
  return t(`points.sources.${source}`);
}

/** A catalogue row's name by code; the code itself while the catalogue loads. */
export function categoryName(
  catalogue: readonly PointsCategory[] | undefined,
  code: PointsCategoryCode,
  text: (value: LocalizedText) => string,
): string {
  const row = catalogue?.find((c) => c.code === code);
  return row ? text(row.name) : code;
}

/** 0..1 as a whole percent ("85 %"); an em dash for null (never 0 % for "nothing planned"). */
export function percent(
  number: (value: number, options?: Intl.NumberFormatOptions) => string,
  value: number | null,
): string {
  return value === null ? '—' : number(value, { style: 'percent', maximumFractionDigits: 0 });
}
