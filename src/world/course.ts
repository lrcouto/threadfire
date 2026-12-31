import { DEFAULT_OBSTACLE_PARAMS, type ObstacleLayout, type ObstacleParams, placeObstacles } from './obstacles';
import { fractalNoise2D, mulberry32 } from './random';
import { type HeightField, sampleHeight } from './heightField';

export { type HeightField, sampleHeight } from './heightField';

/**
 * Procedural flying course: a basin of rolling ground ringed by high cliffs, with
 * an invisible closed-loop route through it that obstacles (gates, pillars,
 * tunnels…) get placed along. Pure data (no Three.js), so it can be tested and
 * regenerated identically from just the seed.
 *
 * Coordinates: x/z on the ground plane, y up. The ground is around y = 0.
 */
export interface CourseParams {
  /** Average distance of the route from the arena's center. */
  routeRadius: number;
  /** How far the route strays in and out, as a fraction of routeRadius. Keep < ~0.35. */
  wiggle: number;
  /** Highest sine harmonic in the route's shape: higher = more, tighter bends. */
  bendiness: number;
  /** Open ground between the route and the foot of the boundary cliffs. */
  boundaryMargin: number;
  /** Horizontal distance from the foot of the cliffs to their top. Smaller = steeper. */
  cliffRun: number;
  cliffHeight: number;
  /** How much the cliff top rises and falls around the arena. */
  cliffVariation: number;
  /** Height of the ground's gentle hills. */
  hills: number;
  /** Small bumpiness on top of the hills, and on the cliffs (×4). */
  roughness: number;
  /** Height of the eroded ridges between gullies (badlands relief) away from the route. */
  ridges: number;
  /** Rough distance between ridges. */
  ridgeSize: number;
  /** Ridges are eased into ledges this tall, like layered rock. 0 = smooth slopes. */
  terraceStep: number;
  /** Half-width of the dry riverbed along the route, kept free of ridges. */
  washWidth: number;
  /** Distance over which the ridges rise to full height beyond the riverbed. */
  washFade: number;
  /** Height-field grid spacing. Larger = fewer, bigger facets (more low-poly). */
  cellSize: number;
  /** Height where the soft ceiling starts. Some rocks (towers) reach past its hard stop. */
  ceiling: number;
  obstacles: ObstacleParams;
}

export const DEFAULT_COURSE_PARAMS: CourseParams = {
  routeRadius: 450,
  wiggle: 0.3,
  bendiness: 6,
  boundaryMargin: 200,
  cliffRun: 40,
  cliffHeight: 320,
  cliffVariation: 50,
  hills: 8,
  roughness: 2,
  ridges: 22,
  ridgeSize: 110,
  terraceStep: 10,
  washWidth: 35,
  washFade: 70,
  cellSize: 8,
  ceiling: 210,
  obstacles: DEFAULT_OBSTACLE_PARAMS,
};

export interface RoutePoint {
  x: number;
  z: number;
}

export interface Course {
  seed: number;
  params: CourseParams;
  field: HeightField;
  /** Closed loop, points 4 units apart: the last connects back to the first. */
  route: RoutePoint[];
  obstacles: ObstacleLayout;
  /** Height where the soft ceiling starts. */
  ceiling: number;
  /** Where to start: on the route, above the ground, facing along it. */
  spawn: { x: number; y: number; z: number; dirX: number; dirZ: number };
}

const ROUTE_SPACING = 4;
const OUTER_MARGIN = 120; // cliff-top plateau kept beyond the cliffs, out to the mesh edge
const SPAWN_HEIGHT = 30; // above the ground

export function generateCourse(seed: number, params: CourseParams = DEFAULT_COURSE_PARAMS): Course {
  const p = params;
  const random = mulberry32(seed);

  // 1. Route: r(θ) = R · (1 + f(θ)), f a sum of seeded sine waves with whole-number
  //    frequencies, so the loop always closes and (one radius per direction) never crosses itself.
  const shape = harmonics(random, Math.max(1, Math.round(p.bendiness)), p.wiggle);
  const routeRadiusAt = (theta: number) => p.routeRadius * (1 + shape(theta));
  const samples = Math.ceil((2 * Math.PI * p.routeRadius) / ROUTE_SPACING);
  const route: RoutePoint[] = [];
  for (let s = 0; s < samples; s++) {
    const theta = (s / samples) * 2 * Math.PI;
    const r = routeRadiusAt(theta);
    route.push({ x: r * Math.cos(theta), z: r * Math.sin(theta) });
  }

  // 2. Grid covering the arena, its cliffs and a strip of cliff top.
  const extent = p.routeRadius * (1 + p.wiggle) + p.boundaryMargin + p.cliffRun + OUTER_MARGIN;
  const cells = Math.ceil((2 * extent) / p.cellSize);
  const field: HeightField = {
    originX: -extent,
    originZ: -extent,
    cellSize: p.cellSize,
    cellsX: cells,
    cellsZ: cells,
    heights: new Float32Array((cells + 1) * (cells + 1)),
  };

  // 3. Heights: rolling ground inside, cliffs rising where the boundary is passed.
  //    The boundary follows the route's shape, boundaryMargin outside it.
  const hillNoise = fractalNoise2D(seed + 1, 2);
  const bumpNoise = fractalNoise2D(seed + 2, 3);
  const cliffTopNoise = fractalNoise2D(seed + 3, 2);
  const ridgeNoise = fractalNoise2D(seed + 4, 3);
  // Distance from the route, roughly: the radial gap, shortened where the route runs
  // slantwise to the radius (slope = dr/dθ / r), so the riverbed keeps its width.
  const routeDistance = (x: number, z: number) => {
    const theta = Math.atan2(z, x), r = routeRadiusAt(theta);
    const slope = (routeRadiusAt(theta + 1e-3) - routeRadiusAt(theta - 1e-3)) / 2e-3 / r;
    return Math.abs(Math.hypot(x, z) - r) / Math.sqrt(1 + slope * slope);
  };
  const row = cells + 1;
  for (let j = 0; j <= cells; j++) {
    const z = field.originZ + j * p.cellSize;
    for (let i = 0; i <= cells; i++) {
      const x = field.originX + i * p.cellSize;
      const past = Math.hypot(x, z) - (routeRadiusAt(Math.atan2(z, x)) + p.boundaryMargin);
      const t = clamp01(past / p.cliffRun);
      const cliff = t * t * (3 - 2 * t); // smoothstep: rounded foot and lip
      const cliffTop = p.cliffHeight + p.cliffVariation * cliffTopNoise(x / 300, z / 300);
      const ground = p.hills * hillNoise(x / 150, z / 150);
      const bumps = p.roughness * (1 + 3 * cliff) * bumpNoise(x / 40, z / 40);
      // Badlands: sharp ridges where the noise crosses zero, gullies between, eased
      // into ledges; fading out into a dry riverbed along the route.
      const wash = smoothstep01((routeDistance(x, z) - p.washWidth) / p.washFade);
      const ridge = (1 - Math.abs(ridgeNoise(x / p.ridgeSize, z / p.ridgeSize))) ** 3;
      const relief = terrace(p.ridges * ridge * wash, p.terraceStep);
      field.heights[j * row + i] = (ground + relief) * (1 - cliff) + cliffTop * cliff + bumps;
    }
  }

  // 4. Obstacles along the route and scattered off it. Towers reach past the ceiling.
  const boundaryAt = (theta: number) => routeRadiusAt(theta) + p.boundaryMargin;
  const obstacles = placeObstacles(route, field, seed, boundaryAt, p.ceiling, p.obstacles);

  // 5. Spawn on the first route point, facing the next.
  const a = route[0], b = route[1];
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  return {
    seed,
    params: { ...p, obstacles: { ...p.obstacles, weights: { ...p.obstacles.weights } } },
    field,
    route,
    obstacles,
    ceiling: p.ceiling,
    spawn: {
      x: a.x,
      y: sampleHeight(field, a.x, a.z) + SPAWN_HEIGHT,
      z: a.z,
      dirX: (b.x - a.x) / len,
      dirZ: (b.z - a.z) / len,
    },
  };
}

/** A random smooth periodic function of θ: Σ a_k sin(kθ + φ_k), k = 1..count, scaled so its peak |f| is exactly `amplitude`. */
function harmonics(random: () => number, count: number, amplitude: number): (theta: number) => number {
  const terms = Array.from({ length: count }, (_, i) => ({
    k: i + 1,
    a: (0.5 + 0.5 * random()) / Math.sqrt(i + 1), // higher harmonics somewhat weaker: bends, not jitter
    phase: random() * 2 * Math.PI,
  }));
  const raw = (theta: number) => terms.reduce((sum, t) => sum + t.a * Math.sin(t.k * theta + t.phase), 0);
  let peak = 0;
  for (let s = 0; s < 720; s++) peak = Math.max(peak, Math.abs(raw((s / 720) * 2 * Math.PI)));
  const scale = amplitude / (peak || 1);
  return (theta) => raw(theta) * scale;
}

function smoothstep01(v: number): number {
  const t = clamp01(v);
  return t * t * (3 - 2 * t);
}

/** Eases heights into flat ledges `step` tall with steep risers between. */
function terrace(h: number, step: number): number {
  if (step <= 0) return h;
  const level = Math.floor(h / step), f = h / step - level;
  const k = 4; // riser steepness
  return (level + f ** k / (f ** k + (1 - f) ** k)) * step;
}

function clamp01(v: number): number {
  return Math.min(Math.max(v, 0), 1);
}
