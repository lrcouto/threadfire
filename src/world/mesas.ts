import type { RoutePoint } from './course';
import { clamp01, smoothstep01, terrace } from './heightField';
import { harmonics, mulberry32 } from './random';

/**
 * Mesas: flat-topped plateaus raised out of the ground's height field, with steep
 * stepped sides and a lumpy outline. They block the view, so the route's bends
 * hide what's ahead. Being part of the ground, they use its mesh, colors and
 * collider; obstacles are placed around them.
 */
export interface Mesa {
  x: number;
  z: number;
  /** Average radius of the outline at the foot. */
  radius: number;
  /** Top height (absolute y). */
  height: number;
  /** Widest the outline gets: radius · (1 + lumps). For spacing. */
  reach: number;
  /** Next to the route (a line-of-sight blocker) or out on the open ground. */
  onRoute: boolean;
  /** Outline: foot radius by direction. */
  edge: (theta: number) => number;
  /** Width of the steep side, from the foot to the top's rim. */
  run: number;
}

export interface MesaParams {
  /** Mesas next to the route, per course (random count in range). */
  routeMin: number;
  routeMax: number;
  /** Mesas in the center, inside the route's loop (as many as fit, up to this). */
  open: number;
  radiusMin: number;
  radiusMax: number;
  /** Ordinary heights: below the ceiling, fly over them. */
  heightMin: number;
  heightMax: number;
  /** Chance that a mesa rises past the ceiling's hard stop: fly around it. */
  tallChance: number;
  /** Ledge height on the sides. */
  terraceStep: number;
}

export const DEFAULT_MESA_PARAMS: MesaParams = {
  routeMin: 4,
  routeMax: 7,
  open: 4,
  radiusMin: 25,
  radiusMax: 55,
  heightMin: 80,
  heightMax: 190,
  tallChance: 0.33,
  terraceStep: 18,
};

const LUMPS = 0.18; // outline wobble, fraction of the radius
const GAP = 25; // free ground between mesas
const SPAWN_CLEAR = 120; // from the spawn point to a mesa's outline

export function placeMesas(
  route: RoutePoint[],
  seed: number,
  /** Distance from the route's center line, roughly (same as the riverbed uses). */
  routeDistance: (x: number, z: number) => number,
  /** Boundary cliffs' foot distance from the center, by direction. */
  boundaryAt: (theta: number) => number,
  /** Soft ceiling height: tall mesas reach past its hard stop. */
  ceiling: number,
  /** Keep this much ground free beside the route (the riverbed). */
  routeClearance: number,
  p: MesaParams = DEFAULT_MESA_PARAMS,
  /** Ground already taken (the side pass): mesas keep off it. */
  blocked: { x: number; z: number; radius: number }[] = [],
): Mesa[] {
  const random = mulberry32(seed + 200);
  const between = (lo: number, hi: number) => lo + random() * (hi - lo);
  const mesas: Mesa[] = [];
  const n = route.length;
  const spawn = route[0];

  const make = (x: number, z: number, radius: number, onRoute: boolean): Mesa => {
    const lumps = harmonics(random, 6, LUMPS);
    const tall = random() < p.tallChance;
    const height = tall ? ceiling + between(30, 70) : between(p.heightMin, p.heightMax);
    return {
      x, z, radius, onRoute,
      // A whole number of ledges, so the top is flat at exactly this height.
      height: p.terraceStep > 0 ? Math.round(height / p.terraceStep) * p.terraceStep : height,
      reach: radius * (1 + LUMPS),
      edge: (theta) => radius * (1 + lumps(theta)),
      run: Math.min(between(20, 40), radius * 0.5), // leaves a flat top even on small mesas
    };
  };
  const fits = (x: number, z: number, reach: number, minRouteGap: number) => {
    const theta = Math.atan2(z, x);
    if (Math.hypot(x, z) + reach > boundaryAt(theta) - 30) return false; // well inside the cliffs
    if (Math.hypot(x - spawn.x, z - spawn.z) < reach + SPAWN_CLEAR) return false;
    if (mesas.some((m) => Math.hypot(m.x - x, m.z - z) < m.reach + reach + GAP)) return false;
    if (blocked.some((b) => Math.hypot(b.x - x, b.z - z) < b.radius + reach + GAP)) return false;
    // Exact check against the route (the polar estimate is only rough).
    for (let s = 0; s < n; s += 2) if (Math.hypot(route[s].x - x, route[s].z - z) < reach + minRouteGap) return false;
    return true;
  };

  // Beside the route, mostly on the inside of bends, where they hide the way ahead.
  const want = p.routeMin + Math.floor(random() * (p.routeMax - p.routeMin + 1));
  for (let tries = 0; tries < 400 && mesas.length < want; tries++) {
    // Prefer bends: of a few random spots, take the one that curves most (largest
    // gap between the route and the chord across ±100 units of it).
    let s = 0, bend = -1;
    for (let k = 0; k < 6; k++) {
      const t = Math.floor(random() * n);
      const pa = route[(t - 25 + n) % n], pb = route[t], pc = route[(t + 25) % n];
      const gap = Math.hypot((pa.x + pc.x) / 2 - pb.x, (pa.z + pc.z) / 2 - pb.z);
      if (gap > bend) { bend = gap; s = t; }
    }
    const a = route[(s - 25 + n) % n], b = route[s], c = route[(s + 25) % n];
    const fx = c.x - a.x, fz = c.z - a.z, len = Math.hypot(fx, fz);
    const lx = -fz / len, lz = fx / len; // left of the route
    // Inside of the bend: from the route point toward the middle of the chord across it.
    const inside = ((a.x + c.x) / 2 - b.x) * lx + ((a.z + c.z) / 2 - b.z) * lz >= 0 ? 1 : -1;
    const side = random() < 0.85 ? inside : -inside;
    const radius = between(p.radiusMin, p.radiusMax);
    const reach = radius * (1 + LUMPS);
    const out = routeClearance + reach + between(0, 25);
    const x = b.x + lx * side * out, z = b.z + lz * side * out;
    if (fits(x, z, reach, routeClearance)) mesas.push(make(x, z, radius, true));
  }

  // A few in the center, inside the route's loop: cover for anyone cutting across.
  // Route samples are evenly spaced in angle, so the route's radius at θ is a lookup.
  const routeRadiusAt = (theta: number) => {
    const q = route[((Math.round((theta / (2 * Math.PI)) * n) % n) + n) % n];
    return Math.hypot(q.x, q.z);
  };
  for (let tries = 0, placed = 0; tries < 300 && placed < p.open; tries++) {
    const theta = random() * 2 * Math.PI;
    const d = Math.sqrt(random()) * routeRadiusAt(theta);
    const x = Math.cos(theta) * d, z = Math.sin(theta) * d;
    const radius = between(p.radiusMin, p.radiusMax);
    const reach = radius * (1 + LUMPS);
    if (routeDistance(x, z) < reach + routeClearance + 60) continue;
    if (!fits(x, z, reach, routeClearance + 60)) continue;
    mesas.push(make(x, z, radius, false));
    placed++;
  }
  return mesas;
}

/**
 * Height of the mesas at (x, z), or -Infinity outside them all: steep stepped sides
 * rising from the outline over `run`, flat top. Combine with the ground by max.
 */
export function mesaHeight(mesas: Mesa[], x: number, z: number, terraceStep: number): number {
  let best = -Infinity;
  for (const m of mesas) {
    const dx = x - m.x, dz = z - m.z;
    const d = Math.hypot(dx, dz);
    if (d > m.reach) continue;
    const inside = (m.edge(Math.atan2(dz, dx)) - d) / m.run;
    if (inside <= 0) continue;
    // Ledges while climbing the side; the very top is left flat at the full height.
    const climb = smoothstep01(clamp01(inside)) * m.height;
    best = Math.max(best, Math.min(m.height, terrace(climb, terraceStep)));
  }
  return best;
}
