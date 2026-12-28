import { USAGE_MAX_RANGE_DAYS, type UsageDay, type UsageRange } from '@/domain';
import { toSofiaDateKey } from '@/i18n/public';

/**
 * Pure helpers of the usage screen (M2g.4): the URL state, the period presets in Sofia days and the
 * points of the daily series. Nothing here reads the store.
 */

export const USAGE_VIEWS = [
  'overview',
  'features',
  'chapters',
  'cities',
  'where',
  'users',
] as const;
export type UsageView = (typeof USAGE_VIEWS)[number];

export const USAGE_PRESETS = ['7d', '30d', '90d', '12m'] as const;
export type UsagePreset = (typeof USAGE_PRESETS)[number];

const PRESET_DAYS: Record<UsagePreset, number> = { '7d': 7, '30d': 30, '90d': 90, '12m': 365 };
export const DEFAULT_USAGE_PRESET: UsagePreset = '30d';

export interface UsageUrlState {
  from: UsageDay | null;
  to: UsageDay | null;
  view: UsageView;
  chapter: string | null;
  feature: string | null;
  user: string | null;
  /** `?minors=0` leaves members under 18 out; the default includes them. */
  includeMinors: boolean;
}

export const DEFAULT_USAGE_URL_STATE: UsageUrlState = {
  from: null,
  to: null,
  view: 'overview',
  chapter: null,
  feature: null,
  user: null,
  includeMinors: true,
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function isDay(value: string | null): value is string {
  if (!value || !DAY.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Adds whole days to a calendar day (pure date arithmetic, no time zone involved). */
export function addDays(day: UsageDay, days: number): UsageDay {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Days from `from` to `to`, both included. */
export function daysBetween(from: UsageDay, to: UsageDay): number {
  return (
    Math.round(
      (new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime()) /
        86_400_000,
    ) + 1
  );
}

/** The Sofia calendar day of an instant: the day bound every usage read uses. */
export function sofiaToday(now: Date = new Date()): UsageDay {
  return toSofiaDateKey(now);
}

/** A preset period that ends today in Sofia. */
export function presetRange(
  preset: UsagePreset,
  now: Date = new Date(),
): { from: UsageDay; to: UsageDay } {
  const to = sofiaToday(now);
  return { from: addDays(to, -(PRESET_DAYS[preset] - 1)), to };
}

/** The preset that matches a range, or null for a custom one. */
export function matchPreset(
  from: UsageDay,
  to: UsageDay,
  now: Date = new Date(),
): UsagePreset | null {
  return (
    USAGE_PRESETS.find((preset) => {
      const range = presetRange(preset, now);
      return range.from === from && range.to === to;
    }) ?? null
  );
}

/** Whether a custom range is acceptable: real days, in order, at most 400 days. */
export function isValidRange(from: UsageDay, to: UsageDay): boolean {
  if (!isDay(from) || !isDay(to) || from > to) return false;
  return daysBetween(from, to) <= USAGE_MAX_RANGE_DAYS;
}

export function parseUsageQuery(params: URLSearchParams): UsageUrlState {
  const from = params.get('from');
  const to = params.get('to');
  const range =
    isDay(from) && isDay(to) && isValidRange(from, to) ? { from, to } : { from: null, to: null };
  const view = params.get('view');
  return {
    ...range,
    view: (USAGE_VIEWS as readonly string[]).includes(view ?? '')
      ? (view as UsageView)
      : 'overview',
    chapter: params.get('chapter') || null,
    feature: params.get('feature') || null,
    user: params.get('user') || null,
    includeMinors: params.get('minors') !== '0',
  };
}

export function serializeUsageQuery(state: UsageUrlState): URLSearchParams {
  const params = new URLSearchParams();
  if (state.from && state.to) {
    params.set('from', state.from);
    params.set('to', state.to);
  }
  if (state.view !== 'overview') params.set('view', state.view);
  if (state.chapter) params.set('chapter', state.chapter);
  if (state.feature) params.set('feature', state.feature);
  if (!state.includeMinors) params.set('minors', '0');
  if (state.user) params.set('user', state.user);
  return params;
}

/** The range a read uses: the URL's, or the default preset. */
export function toUsageRange(state: UsageUrlState, now: Date = new Date()): UsageRange {
  const base =
    state.from && state.to
      ? { from: state.from, to: state.to }
      : presetRange(DEFAULT_USAGE_PRESET, now);
  return { ...base, includeMinors: state.includeMinors };
}

export interface SeriesPoint {
  day: UsageDay;
  value: number;
  x: number;
  y: number;
  /** Bar height from the baseline. */
  height: number;
}

/**
 * Places a daily series in a `width` × `height` box: one slot per day, values scaled to the highest
 * (a flat zero series stays on the baseline).
 */
export function seriesPoints(
  series: ReadonlyArray<{ day: UsageDay; users: number }>,
  width: number,
  height: number,
): SeriesPoint[] {
  if (series.length === 0) return [];
  const max = Math.max(1, ...series.map((point) => point.users));
  const slot = width / series.length;
  return series.map((point, index) => {
    const barHeight = (point.users / max) * height;
    return {
      day: point.day,
      value: point.users,
      x: Math.round((index * slot + slot / 2) * 100) / 100,
      y: Math.round((height - barHeight) * 100) / 100,
      height: Math.round(barHeight * 100) / 100,
    };
  });
}
