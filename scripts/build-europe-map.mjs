#!/usr/bin/env node
/**
 * Builds the bundled map of Europe for /abroad and the usage map (owner, 2026-12-28: "Карта на Европа").
 *
 * Input: Natural Earth 1:50m Admin 0 countries as GeoJSON (public domain, naturalearthdata.com; the same
 * file is in github.com/nvkelso/natural-earth-vector at geojson/ne_50m_admin_0_countries.geojson).
 * Output: apps/member/src/features/abroad/europeMap.data.ts, one SVG path per country, committed so the
 * app build needs no download, no tile service and no third-party request.
 *
 *   curl -sSL -o /some/new/dir/ne_50m_admin_0_countries.geojson \
 *     https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_0_countries.geojson
 *   node scripts/build-europe-map.mjs /some/new/dir/ne_50m_admin_0_countries.geojson
 *
 * Steps: project every ring (equirectangular, x scaled by cos 47°, the bounds below), clip it to the
 * frame plus a margin (so France loses French Guiana and Russia ends at the edge), simplify it
 * (Douglas–Peucker, PIXEL_TOLERANCE in map units), drop rings smaller than MIN_RING_AREA, and round to
 * whole map units. Keep the constants in step with apps/member/src/features/abroad/europeOutline.ts.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const WEST = -11;
const EAST = 36;
const NORTH = 60;
const SOUTH = 34.5;
const STANDARD_PARALLEL = 47;
const MAP_WIDTH = 1000;
const PIXEL_TOLERANCE = 0.9;
const MIN_RING_AREA = 6;
const MARGIN = 12;

const K = Math.cos((STANDARD_PARALLEL * Math.PI) / 180);
const SCALE = MAP_WIDTH / ((EAST - WEST) * K);
const MAP_HEIGHT = Math.round((NORTH - SOUTH) * SCALE);

const project = ([lon, lat]) => [(lon - WEST) * K * SCALE, (NORTH - lat) * SCALE];

/** Sutherland–Hodgman against one edge of the frame. */
function clipEdge(points, inside, intersect) {
  const out = [];
  for (let i = 0; i < points.length; i += 1) {
    const current = points[i];
    const previous = points[(i + points.length - 1) % points.length];
    const curIn = inside(current);
    const prevIn = inside(previous);
    if (curIn) {
      if (!prevIn) out.push(intersect(previous, current));
      out.push(current);
    } else if (prevIn) out.push(intersect(previous, current));
  }
  return out;
}

function clip(points) {
  const minX = -MARGIN;
  const maxX = MAP_WIDTH + MARGIN;
  const minY = -MARGIN;
  const maxY = MAP_HEIGHT + MARGIN;
  const atX = (x) => (a, b) => [x, a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0])];
  const atY = (y) => (a, b) => [a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]), y];
  let p = points;
  p = clipEdge(p, (q) => q[0] >= minX, atX(minX));
  if (p.length) p = clipEdge(p, (q) => q[0] <= maxX, atX(maxX));
  if (p.length) p = clipEdge(p, (q) => q[1] >= minY, atY(minY));
  if (p.length) p = clipEdge(p, (q) => q[1] <= maxY, atY(maxY));
  return p;
}

function perpendicular(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const length = Math.hypot(dx, dy);
  if (length === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  return Math.abs(dy * p[0] - dx * p[1] + b[0] * a[1] - b[1] * a[0]) / length;
}

function douglasPeucker(points, tolerance) {
  if (points.length < 3) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop();
    let index = -1;
    let max = 0;
    for (let i = first + 1; i < last; i += 1) {
      const d = perpendicular(points[i], points[first], points[last]);
      if (d > max) {
        max = d;
        index = i;
      }
    }
    if (max > tolerance && index > 0) {
      keep[index] = 1;
      stack.push([first, index], [index, last]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

function area(points) {
  let sum = 0;
  for (let i = 0; i < points.length; i += 1) {
    const [x1, y1] = points[i];
    const [x2, y2] = points[(i + 1) % points.length];
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum) / 2;
}

function ringPath(ring) {
  // A closed ring: simplify it as two halves so both ends of the split survive.
  let points = clip(ring.map(project));
  if (points.length < 3) return '';
  const half = Math.floor(points.length / 2);
  points = [
    ...douglasPeucker(points.slice(0, half + 1), PIXEL_TOLERANCE).slice(0, -1),
    ...douglasPeucker(points.slice(half), PIXEL_TOLERANCE),
  ];
  const rounded = [];
  for (const [x, y] of points) {
    const q = [Math.round(x), Math.round(y)];
    const prev = rounded.at(-1);
    if (!prev || prev[0] !== q[0] || prev[1] !== q[1]) rounded.push(q);
  }
  if (
    rounded.length > 1 &&
    rounded[0][0] === rounded.at(-1)[0] &&
    rounded[0][1] === rounded.at(-1)[1]
  )
    rounded.pop();
  if (rounded.length < 3 || area(rounded) < MIN_RING_AREA) return '';
  let d = `M${rounded[0][0]} ${rounded[0][1]}`;
  let [px, py] = rounded[0];
  for (const [x, y] of rounded.slice(1)) {
    d += `l${x - px} ${y - py}`;
    [px, py] = [x, y];
  }
  return `${d}z`;
}

function codeOf(properties) {
  for (const key of ['ISO_A2_EH', 'ISO_A2']) {
    const value = properties[key];
    if (typeof value === 'string' && /^[A-Z]{2}$/.test(value)) return value;
  }
  return properties.ADM0_A3;
}

const input = process.argv[2];
if (!input) {
  console.error('usage: node scripts/build-europe-map.mjs <ne_50m_admin_0_countries.geojson>');
  process.exit(1);
}
const collection = JSON.parse(readFileSync(input, 'utf8'));
const paths = {};
for (const feature of collection.features) {
  const geometry = feature.geometry;
  if (!geometry) continue;
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  // Holes (lakes, enclaves) are drawn by the enclosed country itself; only outer rings are kept.
  const d = polygons
    .map((polygon) => ringPath(polygon[0]))
    .filter(Boolean)
    .join('');
  if (!d) continue;
  const code = codeOf(feature.properties);
  paths[code] = (paths[code] ?? '') + d;
}

const codes = Object.keys(paths).sort();
const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, '../apps/member/src/features/abroad/europeMap.data.ts');
const body = [
  '// Generated by scripts/build-europe-map.mjs from Natural Earth 1:50m Admin 0 countries',
  '// (public domain, naturalearthdata.com). Do not edit by hand: run the script again.',
  '// Boundaries are Natural Earth’s de facto lines and draw no claim of this project.',
  '',
  `export const MAP_BOUNDS = { west: ${WEST}, east: ${EAST}, north: ${NORTH}, south: ${SOUTH}, standardParallel: ${STANDARD_PARALLEL} } as const;`,
  `export const MAP_WIDTH = ${MAP_WIDTH};`,
  `export const MAP_HEIGHT = ${MAP_HEIGHT};`,
  '',
  '/** One SVG path per country (ISO 3166-1 alpha-2, or Natural Earth’s ADM0_A3 where there is none). */',
  'export const COUNTRY_PATHS: Readonly<Record<string, string>> = {',
  ...codes.map(
    (code) => `  ${/^[A-Z]{2,3}$/.test(code) ? code : JSON.stringify(code)}: '${paths[code]}',`,
  ),
  '};',
  '',
].join('\n');
writeFileSync(out, body);
console.log(
  `${codes.length} countries, ${body.length} bytes → ${path.relative(process.cwd(), out)}`,
);
