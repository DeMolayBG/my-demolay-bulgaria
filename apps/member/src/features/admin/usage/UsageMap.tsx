import { useTranslation } from 'react-i18next';

import { LAND_PATHS, MAP_HEIGHT, MAP_WIDTH, projectLonLat } from '@/features/abroad/europeOutline';
import { formatNumber, useLocale } from '@/i18n/public';

import { countryLabel } from './featureLabel';

/**
 * Rough centres of the countries on the bundled map of Europe (longitude -11..36, latitude 34.5..60).
 * The daily totals keep no coordinates (only the country and city), so the dots sit on the country.
 */
const COUNTRY_CENTRES: Record<string, readonly [number, number]> = {
  AL: [20.0, 41.1],
  AT: [14.6, 47.6],
  BA: [17.8, 44.2],
  BE: [4.6, 50.6],
  BG: [25.3, 42.7],
  CH: [8.2, 46.8],
  CZ: [15.4, 49.8],
  DE: [10.4, 51.1],
  DK: [9.5, 56.0],
  ES: [-3.6, 40.3],
  FR: [2.4, 46.6],
  GB: [-1.8, 52.6],
  GR: [22.6, 39.4],
  HR: [16.4, 45.2],
  HU: [19.4, 47.2],
  IE: [-8.0, 53.2],
  IT: [12.6, 42.8],
  LU: [6.1, 49.8],
  MD: [28.5, 47.2],
  ME: [19.3, 42.8],
  MK: [21.7, 41.6],
  NL: [5.3, 52.2],
  PL: [19.4, 52.0],
  PT: [-8.2, 39.6],
  RO: [24.9, 45.9],
  RS: [20.8, 44.0],
  SI: [14.8, 46.1],
  SK: [19.7, 48.7],
  TR: [28.0, 40.2],
  UA: [29.0, 49.0],
};

export interface UsageMapProps {
  countries: Array<{ countryCode: string | null; sessions: number }>;
}

/**
 * Sessions by country on the bundled map of Europe (no tiles, no third-party request). Circles
 * are sized by sessions; the same numbers are listed in text under the map.
 */
export function UsageMap({ countries }: UsageMapProps) {
  const { t } = useTranslation();
  const { lang } = useLocale();
  const max = Math.max(1, ...countries.map((row) => row.sessions));
  const placed = countries.filter((row) => row.countryCode && COUNTRY_CENTRES[row.countryCode]);

  return (
    <figure className="flex flex-col gap-2">
      <div className="overflow-hidden rounded-lg border bg-info-soft/40">
        <svg
          viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`}
          className="block h-auto w-full"
          aria-hidden="true"
          focusable="false"
        >
          <g className="fill-card stroke-muted-foreground/40" strokeWidth="0.8">
            {LAND_PATHS.map((country) => (
              <path key={country.code} d={country.path} strokeLinejoin="round" />
            ))}
          </g>
          {placed.map((row) => {
            const [x, y] = projectLonLat(COUNTRY_CENTRES[row.countryCode as string]!);
            const r = 7 + Math.sqrt(row.sessions / max) * 30;
            return (
              <circle
                key={row.countryCode}
                cx={x}
                cy={y}
                r={r}
                className="fill-primary/40 stroke-primary"
                strokeWidth="1.5"
              />
            );
          })}
        </svg>
      </div>
      <figcaption>
        <ul
          className="flex flex-wrap gap-x-4 gap-y-1 text-sm"
          aria-label={t('adminUsage.where.mapList')}
        >
          {countries.map((row) => (
            <li key={row.countryCode ?? 'unknown'}>
              {t('adminUsage.where.mapItem', {
                country: countryLabel(row.countryCode, lang, t),
                sessions: formatNumber(row.sessions, lang),
              })}
            </li>
          ))}
        </ul>
      </figcaption>
    </figure>
  );
}
