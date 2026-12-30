import type { RoutePoint } from './course';
import { type HeightField, sampleHeight } from './heightField';
import { mulberry32 } from './random';

/**
 * Obstacle layout for a course, as plain data: what goes where, not how it looks.
 * Features (gates, gate runs, weave poles, pillar forests) are placed along the
 * route, each facing along it; single pillars and small clusters are scattered
 * over the open ground away from the route. Everything is built from two parts:
 * tapered pillars and oriented boxes.
 */

/** Vertical tapered rock column. Base sunk slightly into the ground. */
export interface PillarPart {
  x: number;
  z: number;
  baseY: number;
  radius: number;
  height: number;
}

/** Box with its center at (x, y, z), turned by `yaw` about the vertical axis. */
export interface BoxPart {
  x: number;
  y: number;
  z: number;
  yaw: number;
  sizeX: number;
  sizeY: number;
  sizeZ: number;
}

export type FeatureKind = 'gate' | 'gateRun' | 'weave' | 'forest' | 'scatter';

/** One placed obstacle, for spacing checks, debugging and tests. */
export interface Feature {
  kind: FeatureKind;
  /** Center and radius of the ground area it covers. */
  x: number;
  z: number;
  radius: number;
  /** Route sample index it was placed at (-1 for scatter). */
  routeIndex: number;
}

export interface ObstacleLayout {
  pillars: PillarPart[];
  boxes: BoxPart[];
  features: Feature[];
  /** Highest point of any obstacle. */
  tallest: number;
}

export interface ObstacleParams {
  /** Distance along the route between one feature and the next. */
  spacingMin: number;
  spacingMax: number;
  /** Relative chance of each feature type along the route. */
  weights: Record<Exclude<FeatureKind, 'scatter'>, number>;
  /** Attempts at scattered pillars/clusters off the route. */
  scatterTries: number;
  /** Scattered pillars keep at least this far from the route. */
  routeClearance: number;
  /** No features within this distance along the route ahead of the spawn point (and a quarter of it behind). */
  spawnClearance: number;
}

export const DEFAULT_OBSTACLE_PARAMS: ObstacleParams = {
  spacingMin: 90,
  spacingMax: 170,
  weights: { gate: 3, gateRun: 1.5, weave: 1.5, forest: 3 },
  scatterTries: 250,
  routeClearance: 40,
  spawnClearance: 150,
};

const ROUTE_SPACING = 4; // must match course.ts
const FEATURE_GAP = 20; // free ground kept between features
const SINK = 2; // how far pillars and posts go into the ground

export function placeObstacles(
  route: RoutePoint[],
  field: HeightField,
  seed: number,
  /** Boundary cliffs' foot distance from the center, by direction. */
  boundaryAt: (theta: number) => number,
  params: ObstacleParams = DEFAULT_OBSTACLE_PARAMS,
): ObstacleLayout {
  const p = params;
  const random = mulberry32(seed + 100);
  const between = (lo: number, hi: number) => lo + random() * (hi - lo);
  const layout: ObstacleLayout = { pillars: [], boxes: [], features: [], tallest: 0 };
  const n = route.length;

  const groundUnder = (x: number, z: number, radius: number) => {
    let low = sampleHeight(field, x, z);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * 2 * Math.PI;
      low = Math.min(low, sampleHeight(field, x + Math.cos(a) * radius, z + Math.sin(a) * radius));
    }
    return low - SINK;
  };
  const addPillar = (x: number, z: number, radius: number, height: number) => {
    const baseY = groundUnder(x, z, radius);
    layout.pillars.push({ x, z, baseY, radius, height: height + SINK });
    layout.tallest = Math.max(layout.tallest, baseY + height + SINK);
  };
  const addBox = (b: BoxPart) => {
    layout.boxes.push(b);
    layout.tallest = Math.max(layout.tallest, b.y + b.sizeY / 2);
  };
  // Route features go between `start` and `end`, keeping the stretch around the spawn point clear.
  const start = Math.ceil(p.spawnClearance / ROUTE_SPACING);
  const end = n - Math.ceil(p.spawnClearance / 4 / ROUTE_SPACING);
  const spawn = route[0];
  const fits = (x: number, z: number, radius: number) =>
    Math.hypot(x - spawn.x, z - spawn.z) > radius + p.spawnClearance / 4 &&
    layout.features.every((f) => Math.hypot(f.x - x, f.z - z) > f.radius + radius + FEATURE_GAP);
  const distanceToRoute = (x: number, z: number) => {
    let best = Infinity;
    for (let s = 0; s < n; s += 2) best = Math.min(best, Math.hypot(route[s].x - x, route[s].z - z));
    return best;
  };

  // A frame at route sample s: point, forward (along the route) and side (to the left).
  const frame = (s: number) => {
    const a = route[(s - 1 + n) % n], b = route[(s + 1) % n], c = route[s % n];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const fx = (b.x - a.x) / len, fz = (b.z - a.z) / len;
    return { x: c.x, z: c.z, fx, fz, sx: fz, sz: -fx };
  };

  // A gate: two square posts across the route and a crossbar. Opening faces along the route.
  const addGate = (s: number, offset: number, width: number, height: number) => {
    const f = frame(s);
    const cx = f.x + f.sx * offset, cz = f.z + f.sz * offset;
    const post = between(4, 7);
    const yaw = Math.atan2(f.sx, f.sz); // box local +Z along the side direction
    const ground = groundUnder(cx, cz, width / 2 + post);
    for (const side of [-1, 1]) {
      const d = side * (width / 2 + post / 2);
      addBox({ x: cx + f.sx * d, y: ground + height / 2, z: cz + f.sz * d, yaw, sizeX: post, sizeY: height, sizeZ: post });
    }
    const bar = between(4, 6);
    addBox({ x: cx, y: ground + height + bar / 2, z: cz, yaw, sizeX: post, sizeY: bar, sizeZ: width + 2 * post });
    return width / 2 + post;
  };

  const features: Record<Exclude<FeatureKind, 'scatter'>, (s: number) => Feature | null> = {
    gate: (s) => {
      const f = frame(s);
      const width = between(25, 60), height = between(40, 150);
      const radius = width / 2 + 10;
      if (!fits(f.x, f.z, radius)) return null;
      addGate(s, 0, width, height);
      return { kind: 'gate', x: f.x, z: f.z, radius, routeIndex: s };
    },
    gateRun: (s) => {
      // 2–3 gates in a row along the route, a little offset side to side, like hurdles.
      const count = 2 + Math.floor(random() * 2);
      const step = Math.round(between(35, 50) / ROUTE_SPACING);
      if (s + (count - 1) * step >= end) return null; // would run into the spawn stretch
      const width = between(25, 45), height = between(40, 110);
      const mid = frame(s + Math.floor(((count - 1) * step) / 2));
      const radius = ((count - 1) * step * ROUTE_SPACING) / 2 + width / 2 + 12;
      if (!fits(mid.x, mid.z, radius)) return null;
      for (let g = 0; g < count; g++) addGate(s + g * step, between(-6, 6), width * between(0.9, 1.1), height * between(0.85, 1.15));
      return { kind: 'gateRun', x: mid.x, z: mid.z, radius, routeIndex: s };
    },
    weave: (s) => {
      // A line of thin spires along the route, alternating side to side: slalom.
      const count = 4 + Math.floor(random() * 5);
      const step = Math.round(between(18, 30) / ROUTE_SPACING);
      if (s + (count - 1) * step >= end) return null; // would run into the spawn stretch
      const swing = between(5, 10);
      const mid = frame(s + Math.floor(((count - 1) * step) / 2));
      const radius = ((count - 1) * step * ROUTE_SPACING) / 2 + swing + 10;
      if (!fits(mid.x, mid.z, radius)) return null;
      const height = between(50, 110);
      for (let k = 0; k < count; k++) {
        const f = frame(s + k * step);
        const side = (k % 2 === 0 ? 1 : -1) * swing;
        addPillar(f.x + f.sx * side, f.z + f.sz * side, between(1.5, 2.5), height * between(0.85, 1.15));
      }
      return { kind: 'weave', x: mid.x, z: mid.z, radius, routeIndex: s };
    },
    forest: (s) => {
      // A cluster of mixed pillars around the route, keeping a lane free along it.
      const f = frame(s);
      const area = between(50, 90);
      const radius = area + 15; // pillars near the edge reach up to 14 past `area`
      if (!fits(f.x, f.z, radius)) return null;
      const lane = between(12, 20);
      const placed: { x: number; z: number; r: number }[] = [];
      const want = 6 + Math.floor(random() * 10);
      for (let tries = 0; tries < want * 20 && placed.length < want; tries++) {
        const a = random() * 2 * Math.PI, d = Math.sqrt(random()) * area;
        const x = f.x + Math.cos(a) * d, z = f.z + Math.sin(a) * d;
        const r = 3 + random() ** 1.5 * 11;
        if (distanceToRoute(x, z) < lane + r) continue;
        if (placed.some((q) => Math.hypot(q.x - x, q.z - z) < q.r + r + 6)) continue;
        placed.push({ x, z, r });
        addPillar(x, z, r, 40 + random() ** 2 * 160);
      }
      return { kind: 'forest', x: f.x, z: f.z, radius, routeIndex: s };
    },
  };

  // Walk the route.
  const kinds = Object.keys(p.weights) as (keyof typeof p.weights)[];
  const totalWeight = kinds.reduce((sum, k) => sum + p.weights[k], 0);
  const pick = () => {
    let r = random() * totalWeight;
    for (const k of kinds) {
      r -= p.weights[k];
      if (r < 0) return k;
    }
    return kinds[kinds.length - 1];
  };
  for (let s = start; s < end; ) {
    const feature = features[pick()](s);
    if (feature) layout.features.push(feature);
    s += Math.round(between(p.spacingMin, p.spacingMax) / ROUTE_SPACING);
  }

  // Scatter single pillars and small clusters over the open ground, off the route.
  for (let t = 0; t < p.scatterTries; t++) {
    const theta = random() * 2 * Math.PI;
    const d = Math.sqrt(random()) * (boundaryAt(theta) - 30);
    const x = Math.cos(theta) * d, z = Math.sin(theta) * d;
    const cluster = random() < 0.3 ? 2 + Math.floor(random() * 3) : 1;
    const spread = cluster > 1 ? 25 : 0;
    const radius = spread + 12;
    if (Math.hypot(x - spawn.x, z - spawn.z) < p.spawnClearance / 2 + radius) continue;
    if (distanceToRoute(x, z) < p.routeClearance + radius) continue;
    if (!fits(x, z, radius)) continue;
    for (let k = 0; k < cluster; k++) {
      const a = (k / cluster) * 2 * Math.PI + random();
      addPillar(x + Math.cos(a) * spread * (k ? 1 : 0), z + Math.sin(a) * spread * (k ? 1 : 0), between(3, 12), 30 + random() ** 2 * 150);
    }
    layout.features.push({ kind: 'scatter', x, z, radius, routeIndex: -1 });
  }

  return layout;
}
