import { geoContains, geoInterpolate } from 'd3-geo';
import type { GeoPermissibleObjects } from 'd3-geo';

export type Point = [lon: number, lat: number];

const inNorthAmerica = ([lon, lat]: Point) => lon > -130 && lon < -55 && lat > 12 && lat < 62;
const inEurope = ([lon, lat]: Point) => lon > -12 && lon < 45 && lat > 35 && lat < 71;

/** Out past Newfoundland and in through the Western Approaches: the straight line between the
 * two runs over Labrador, and a turtle should get to swim. */
function atlantic(from: Point, to: Point): Point[] {
  const west: Point[] = from[0] < -84 ? [[-80, 37.5]] : [];
  const east: Point[] = to[1] > 49.5 && to[0] > 3 ? [[-3.2, 50.1], [2.4, 52.2], [6.4, 54.2], [8.4, 53.9]] : [];
  return [from, ...west, [-72, 37.5], [-52, 42], [-28, 47], [-10, 49], ...east, to];
}

/** A smooth curve through the points (Catmull-Rom). */
function curve(points: Point[], u: number): Point {
  const n = points.length - 1;
  const s = Math.min(1, Math.max(0, u)) * n;
  const i = Math.min(n - 1, Math.floor(s));
  const f = s - i;
  const at = (j: number) => points[Math.min(n, Math.max(0, j))]!;
  const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
  const mix = (k: 0 | 1) =>
    0.5 * (2 * b[k] + (c[k] - a[k]) * f + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * f * f + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * f ** 3);
  return [mix(0), mix(1)];
}

export interface Route {
  /** Where along the way, 0 to 1 at an even pace. */
  at(u: number): Point;
  /** How much it is swimming there: 0 on land, 1 at sea. */
  sea(u: number): number;
}

const STEPS = 160;

export function planRoute(from: Point, to: Point, land: GeoPermissibleObjects): Route {
  let path: (u: number) => Point;
  if (inNorthAmerica(from) && inEurope(to)) {
    const pts = atlantic(from, to);
    path = (u) => curve(pts, u);
  } else if (inEurope(from) && inNorthAmerica(to)) {
    const pts = atlantic(to, from).reverse();
    path = (u) => curve(pts, u);
  } else {
    path = geoInterpolate(from, to);
  }

  // Even steps along the way, however the points it was drawn from are spaced.
  const lengths = [0];
  let prev = path(0);
  for (let i = 1; i <= STEPS * 2; i++) {
    const p = path(i / (STEPS * 2));
    const dLon = ((p[0] - prev[0] + 540) % 360) - 180;
    lengths.push(lengths[i - 1]! + Math.hypot(dLon * Math.cos((p[1] * Math.PI) / 180), p[1] - prev[1]));
    prev = p;
  }
  const total = lengths[lengths.length - 1]! || 1;
  const points: Point[] = [];
  for (let i = 0, j = 0; i <= STEPS; i++) {
    const want = (i / STEPS) * total;
    while (j < lengths.length - 2 && lengths[j + 1]! < want) j++;
    const span = lengths[j + 1]! - lengths[j]! || 1;
    points.push(path((j + (want - lengths[j]!) / span) / (STEPS * 2)));
  }
  const wet = points.map((p) => (geoContains(land, p) ? 0 : 1));
  // Averaged over a few steps so it wades in and out rather than snapping.
  const seas = wet.map((_, i) => {
    const near = wet.slice(Math.max(0, i - 3), i + 4);
    return near.reduce<number>((a, b) => a + b, 0) / near.length;
  });
  const between = (u: number) => {
    const s = Math.min(1, Math.max(0, u)) * STEPS;
    const i = Math.min(STEPS - 1, Math.floor(s));
    return { i, f: s - i };
  };
  return {
    at(u) {
      const { i, f } = between(u);
      const [a, b] = [points[i]!, points[i + 1]!];
      const dLon = ((b[0] - a[0] + 540) % 360) - 180;
      return [a[0] + dLon * f, a[1] + (b[1] - a[1]) * f];
    },
    sea(u) {
      const { i, f } = between(u);
      return seas[i]! + (seas[i + 1]! - seas[i]!) * f;
    },
  };
}
