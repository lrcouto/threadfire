import { fractalNoise2D, mulberry32 } from './random';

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
  /** Height-field grid spacing. Larger = fewer, bigger facets (more low-poly). */
  cellSize: number;
  /**
   * Where the soft ceiling starts. Placeholder until obstacles exist; then it
   * becomes "a little above the tallest obstacle".
   */
  ceiling: number;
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
  cellSize: 8,
  ceiling: 230,
};

/** A regular grid of heights. Vertex (i, j) is at x = originX + i·cellSize, z = originZ + j·cellSize. */
export interface HeightField {
  originX: number;
  originZ: number;
  cellSize: number;
  /** Number of cells along x and z (vertices are one more). */
  cellsX: number;
  cellsZ: number;
  /** Row-major by z: index = j * (cellsX + 1) + i. */
  heights: Float32Array;
}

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
      field.heights[j * row + i] = ground * (1 - cliff) + cliffTop * cliff + bumps;
    }
  }

  // 4. Spawn on the first route point, facing the next.
  const a = route[0], b = route[1];
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  return {
    seed,
    params: { ...p },
    field,
    route,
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

/**
 * Height of the terrain surface at (x, z), exactly as the mesh and the collider
 * see it: each cell is two triangles split along its (i, j)–(i+1, j+1) diagonal.
 * Outside the grid: clamped to the edge.
 */
export function sampleHeight(field: HeightField, x: number, z: number): number {
  const fx = Math.min(Math.max((x - field.originX) / field.cellSize, 0), field.cellsX);
  const fz = Math.min(Math.max((z - field.originZ) / field.cellSize, 0), field.cellsZ);
  const i = Math.min(Math.floor(fx), field.cellsX - 1);
  const j = Math.min(Math.floor(fz), field.cellsZ - 1);
  const u = fx - i, v = fz - j;
  const row = field.cellsX + 1;
  const h = field.heights;
  const h00 = h[j * row + i], h10 = h[j * row + i + 1];
  const h01 = h[(j + 1) * row + i], h11 = h[(j + 1) * row + i + 1];
  return v >= u
    ? h00 + (h11 - h01) * u + (h01 - h00) * v // triangle (i,j) (i,j+1) (i+1,j+1)
    : h00 + (h10 - h00) * u + (h11 - h10) * v; // triangle (i,j) (i+1,j+1) (i+1,j)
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

function clamp01(v: number): number {
  return Math.min(Math.max(v, 0), 1);
}
