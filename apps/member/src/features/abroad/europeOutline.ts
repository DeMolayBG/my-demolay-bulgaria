import { COUNTRY_PATHS, MAP_BOUNDS, MAP_HEIGHT, MAP_WIDTH } from './europeMap.data';
import type { CountryCode } from './jurisdictions';

/**
 * The bundled map of Europe for /abroad and the usage map (owner, 2026-12-28: "Карта на Европа"). It
 * replaces the hand-drawn outline of M2g.6 and keeps Decision 15: bundled, no tile service, no
 * third-party request.
 *
 * Source: Natural Earth 1:50m Admin 0 countries (public domain, naturalearthdata.com; mirrored at
 * github.com/nvkelso/natural-earth-vector). `scripts/build-europe-map.mjs` clips, simplifies and
 * projects it into `europeMap.data.ts`; run the script again rather than editing that file. The borders
 * are Natural Earth's de facto lines and state no position of this project.
 *
 * Projection: equirectangular with x scaled by cos 47°, longitude -11..36 and latitude 60..34.5 onto
 * MAP_WIDTH × MAP_HEIGHT.
 */

export { MAP_HEIGHT, MAP_WIDTH };

type LonLat = readonly [number, number];

const K = Math.cos((MAP_BOUNDS.standardParallel * Math.PI) / 180);
const SCALE = MAP_WIDTH / ((MAP_BOUNDS.east - MAP_BOUNDS.west) * K);

/** Longitude/latitude to map units, as the build script projects the shapes. */
export function projectLonLat([lon, lat]: LonLat): [number, number] {
  return [(lon - MAP_BOUNDS.west) * K * SCALE, (MAP_BOUNDS.north - lat) * SCALE];
}

/** Every country of the frame, for the plain land under the highlighted ones. */
export const LAND_PATHS: readonly { code: string; path: string }[] = Object.entries(
  COUNTRY_PATHS,
).map(([code, path]) => ({ code, path }));

/** All land in one path (the usage map draws it under its circles). */
export const LAND_PATH = LAND_PATHS.map((country) => country.path).join('');

export interface CountryShape {
  path: string;
  labelX: number;
  labelY: number;
  /** Where the label sits against its point ('end' puts it to the west, in the sea). */
  labelAnchor: 'start' | 'middle' | 'end';
}

/** Label points, placed by hand so each name sits on its country or just off its coast. */
const LABELS: Record<CountryCode, { at: LonLat; anchor?: CountryShape['labelAnchor'] }> = {
  PT: { at: [-8.0, 39.7] },
  FR: { at: [2.4, 46.8] },
  DE: { at: [10.3, 51.2] },
  CZ: { at: [15.4, 49.8] },
  IT: { at: [12.4, 42.9] },
  RS: { at: [20.9, 44.1] },
  // too small for its name: the label sits in the Ionian Sea, off its southern coast
  AL: { at: [19.9, 39.5], anchor: 'end' },
  GR: { at: [22.4, 39.25] },
  BG: { at: [25.3, 42.75] },
  RO: { at: [24.8, 46.0] },
};

export const COUNTRY_SHAPES: Record<CountryCode, CountryShape> = Object.fromEntries(
  (Object.keys(LABELS) as CountryCode[]).map((code) => {
    const { at, anchor = 'middle' } = LABELS[code];
    const [labelX, labelY] = projectLonLat(at);
    return [code, { path: COUNTRY_PATHS[code] ?? '', labelX, labelY, labelAnchor: anchor }];
  }),
) as Record<CountryCode, CountryShape>;
